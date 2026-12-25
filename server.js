import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initializeApp, applicationDefault, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import {
  isValidVitEmail,
  extractPrnFromEmail,
  extractFirstNameFromEmail,
  validateReportPayload,
  cleanMultiline,
  MATCH_THRESHOLD,
} from './lib/validation.js';
import { scoreReportPair, meetsMatchThreshold } from './lib/aiMatcher.js';
import { sendMatchEmails, isEmailConfigured } from './lib/mailer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load local .env file if present (for local Gmail SMTP / Gemini testing).
// Never overrides environment variables already set by the host environment.
const localEnvPath = path.join(__dirname, '.env');
if (fs.existsSync(localEnvPath)) {
  for (const rawLine of fs.readFileSync(localEnvPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

// Load Firebase config generated during provisioning
const firebaseConfigPath = path.join(__dirname, 'firebase-applet-config.json');
let firebaseConfig = {};
if (fs.existsSync(firebaseConfigPath)) {
  firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));
}

const projectId = firebaseConfig.projectId || process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT;
const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({
      projectId,
      credential: applicationDefault(),
    });

const adminAuth = getAuth(adminApp);
const db = databaseId && databaseId !== '(default)'
  ? getFirestore(adminApp, databaseId)
  : getFirestore(adminApp);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '768kb' }));

// Health check (unauthenticated)
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'vit-pune-lost-found',
    threshold: MATCH_THRESHOLD,
    emailConfigured: isEmailConfigured(),
  });
});

// Middleware: Verify Firebase ID token AND strictly enforce firstname.prn@vit.edu
async function requireVitStudent(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required. Please sign in with your @vit.edu account.' });
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken) {
      return res.status(401).json({ error: 'Missing authentication token.' });
    }
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (!decoded.email || !decoded.email_verified) {
      return res.status(403).json({ error: 'A verified Google email address is required.' });
    }
    if (!isValidVitEmail(decoded.email)) {
      return res.status(403).json({
        error: `Access restricted to VIT Pune student emails matching firstname.prn@vit.edu. (${decoded.email} is not permitted.)`,
      });
    }
    req.student = {
      uid: decoded.uid,
      email: decoded.email.trim().toLowerCase(),
      displayName: (decoded.name || extractFirstNameFromEmail(decoded.email)).slice(0, 120),
      prn: extractPrnFromEmail(decoded.email),
      photoURL: typeof decoded.picture === 'string' ? decoded.picture.slice(0, 500) : '',
    };
    return next();
  } catch (err) {
    console.error('Auth verification error:', err.message);
    return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
}

function getBaseUrl(req) {
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'http').toString().split(',')[0].trim();
  const host = (req.headers['x-forwarded-host'] || req.get('host') || '').toString().split(',')[0].trim();
  if (!host) return '';
  return `${proto}://${host}`;
}

function buildPublicSummary(report) {
  return {
    title: report.title,
    category: report.category,
    brand: report.brand || '',
    color: report.color,
    campusLocation: report.campusLocation,
    locationDetail: report.locationDetail || '',
    eventDate: report.eventDate,
    approxTime: report.approxTime || '',
    description: report.description,
    // Optional photo is shared ONLY inside a matched (>85%) case between the paired Owner and Finder.
    photoDataUrl: typeof report.photoDataUrl === 'string' ? report.photoDataUrl : '',
    // uniqueMark is intentionally NOT leaked to the counterpart summary for anti-fake-claim verification!
  };
}

// Run AI matching for a single report against open opposite-type reports from OTHER students
async function runMatchingForReport(reportId, reportData, appUrl) {
  const oppositeType = reportData.type === 'lost' ? 'found' : 'lost';
  const candidatesSnap = await db
    .collection('reports')
    .where('type', '==', oppositeType)
    .where('status', 'in', ['open', 'matched'])
    .get();

  // Check existing matches for this report so we never duplicate pairs or re-match dismissed pairs
  const existingField = reportData.type === 'lost' ? 'lostReportId' : 'foundReportId';
  const existingSnap = await db
    .collection('matches')
    .where(existingField, '==', reportId)
    .get();

  const existingPairs = new Set();
  for (const doc of existingSnap.docs) {
    const d = doc.data();
    existingPairs.add(`${d.lostReportId}::${d.foundReportId}`);
  }

  const createdMatches = [];

  for (const doc of candidatesSnap.docs) {
    if (doc.id === reportId) continue;
    const candidate = doc.data();
    // Never match a student's own report with themselves
    if (candidate.ownerId === reportData.ownerId) continue;

    const lostReport = reportData.type === 'lost' ? { id: reportId, ...reportData } : { id: doc.id, ...candidate };
    const foundReport = reportData.type === 'found' ? { id: reportId, ...reportData } : { id: doc.id, ...candidate };

    const pairKey = `${lostReport.id}::${foundReport.id}`;
    if (existingPairs.has(pairKey)) continue;

    const result = await scoreReportPair(lostReport, foundReport);

    if (meetsMatchThreshold(result.score)) {
      const now = new Date().toISOString();
      const matchRef = db.collection('matches').doc();
      const matchDoc = {
        id: matchRef.id,
        lostReportId: lostReport.id,
        foundReportId: foundReport.id,
        lostOwnerId: lostReport.ownerId,
        lostOwnerName: lostReport.ownerName,
        lostOwnerEmail: lostReport.ownerEmail,
        finderId: foundReport.ownerId,
        finderName: foundReport.ownerName,
        finderEmail: foundReport.ownerEmail,
        participantIds: [lostReport.ownerId, foundReport.ownerId],
        score: result.score,
        matchEngine: result.matchEngine,
        matchReason: result.matchReason,
        breakdown: result.breakdown,
        lostSummary: buildPublicSummary(lostReport),
        foundSummary: buildPublicSummary(foundReport),
        emailStatus: { owner: 'pending', finder: 'pending', sentAt: now, note: '' },
        status: 'active',
        ownerConfirmed: false,
        finderConfirmed: false,
        createdAt: now,
        updatedAt: now,
      };

      // Send role-based emails to BOTH students
      const emailStatus = await sendMatchEmails(matchDoc, appUrl);
      matchDoc.emailStatus = emailStatus;

      const batch = db.batch();
      batch.set(matchRef, matchDoc);

      // Update both reports as matched
      batch.update(db.collection('reports').doc(lostReport.id), {
        status: 'matched',
        matchedCount: (lostReport.matchedCount || 0) + 1,
        updatedAt: now,
      });
      batch.update(db.collection('reports').doc(foundReport.id), {
        status: 'matched',
        matchedCount: (foundReport.matchedCount || 0) + 1,
        updatedAt: now,
      });

      // Create separate private role-based notifications for Owner and Finder
      const ownerNotifRef = db.collection('notifications').doc();
      batch.set(ownerNotifRef, {
        recipientId: lostReport.ownerId,
        matchId: matchRef.id,
        role: 'owner',
        title: `${result.score}% match found for your lost ${lostReport.title}`,
        body: `A verified VIT Pune finder (${foundReport.ownerName}) reported a matching item near ${foundReport.campusLocation}. Open this private case to verify and coordinate handoff.`,
        score: result.score,
        read: false,
        emailStatus: emailStatus.owner,
        createdAt: now,
      });

      const finderNotifRef = db.collection('notifications').doc();
      batch.set(finderNotifRef, {
        recipientId: foundReport.ownerId,
        matchId: matchRef.id,
        role: 'finder',
        title: `Owner matched (${result.score}%) for found ${foundReport.title}`,
        body: `A verified VIT Pune student (${lostReport.ownerName}) reported losing a matching item near ${lostReport.campusLocation}. Verify the secret detail before handing it over.`,
        score: result.score,
        read: false,
        emailStatus: emailStatus.finder,
        createdAt: now,
      });

      await batch.commit();
      createdMatches.push({
        id: matchRef.id,
        score: result.score,
        emailStatus,
      });
    }
  }

  return createdMatches;
}

// POST /api/auth/sync — Upsert student profile after verified Google Sign-In
app.post('/api/auth/sync', requireVitStudent, async (req, res) => {
  try {
    const now = new Date().toISOString();
    const userRef = db.collection('users').doc(req.student.uid);
    const snap = await userRef.get();
    const profile = {
      uid: req.student.uid,
      email: req.student.email,
      displayName: req.student.displayName,
      prn: req.student.prn,
      photoURL: req.student.photoURL,
      createdAt: snap.exists ? snap.data().createdAt || now : now,
      lastLoginAt: now,
    };
    await userRef.set(profile, { merge: true });
    return res.json({ ok: true, student: profile, emailConfigured: isEmailConfigured() });
  } catch (err) {
    console.error('Error syncing student profile:', err);
    return res.status(500).json({ error: 'Unable to save student profile.' });
  }
});

// POST /api/reports — Submit a private Lost or Found report + trigger AI matching (>85%)
app.post('/api/reports', requireVitStudent, async (req, res) => {
  try {
    const validation = validateReportPayload(req.body);
    if (!validation.ok) {
      return res.status(400).json({ error: validation.errors[0], errors: validation.errors });
    }

    const now = new Date().toISOString();
    const reportRef = db.collection('reports').doc();
    const reportData = {
      ownerId: req.student.uid,
      ownerName: req.student.displayName,
      ownerEmail: req.student.email,
      ...validation.data,
      status: 'open',
      matchedCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    await reportRef.set(reportData);

    const newMatches = await runMatchingForReport(reportRef.id, reportData, getBaseUrl(req));

    return res.status(201).json({
      ok: true,
      reportId: reportRef.id,
      matchesFound: newMatches.length,
      matches: newMatches,
      threshold: MATCH_THRESHOLD,
      emailConfigured: isEmailConfigured(),
    });
  } catch (err) {
    console.error('Error creating report:', err);
    return res.status(500).json({ error: 'Could not submit report. Please try again.' });
  }
});

// POST /api/reports/:reportId/scan — Re-run AI match scan on an existing open/matched report owned by caller
app.post('/api/reports/:reportId/scan', requireVitStudent, async (req, res) => {
  try {
    const { reportId } = req.params;
    const reportRef = db.collection('reports').doc(reportId);
    const snap = await reportRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Report not found.' });
    }
    const reportData = snap.data();
    if (reportData.ownerId !== req.student.uid) {
      return res.status(403).json({ error: 'You can only scan your own private reports.' });
    }
    if (reportData.status === 'resolved') {
      return res.status(400).json({ error: 'This report is already resolved.' });
    }
    const newMatches = await runMatchingForReport(reportId, reportData, getBaseUrl(req));
    return res.json({
      ok: true,
      matchesFound: newMatches.length,
      matches: newMatches,
    });
  } catch (err) {
    console.error('Error scanning report:', err);
    return res.status(500).json({ error: 'Match scan failed. Please try again.' });
  }
});

// DELETE /api/reports/:reportId — Delete an unresolved report owned by caller
app.delete('/api/reports/:reportId', requireVitStudent, async (req, res) => {
  try {
    const { reportId } = req.params;
    const reportRef = db.collection('reports').doc(reportId);
    const snap = await reportRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Report not found.' });
    }
    const reportData = snap.data();
    if (reportData.ownerId !== req.student.uid) {
      return res.status(403).json({ error: 'You can only delete your own reports.' });
    }
    if (reportData.status === 'matched') {
      return res.status(400).json({ error: 'This report has an active match. Open the match to resolve or dismiss it first.' });
    }
    await reportRef.delete();
    return res.json({ ok: true });
  } catch (err) {
    console.error('Error deleting report:', err);
    return res.status(500).json({ error: 'Could not delete report.' });
  }
});

// GET /api/matches — Fetch only caller's non-dismissed matches strictly above 85%
app.get('/api/matches', requireVitStudent, async (req, res) => {
  try {
    const uid = req.student.uid;
    const [lostSnap, foundSnap] = await Promise.all([
      db.collection('matches').where('lostOwnerId', '==', uid).get(),
      db.collection('matches').where('finderId', '==', uid).get(),
    ]);

    const merged = new Map();
    for (const doc of [...lostSnap.docs, ...foundSnap.docs]) {
      const data = doc.data();
      if (!meetsMatchThreshold(data.score)) continue;
      if (data.status !== 'active' && data.status !== 'resolved') continue;
      if (data.lostOwnerId !== uid && data.finderId !== uid) continue;
      merged.set(doc.id, { id: doc.id, ...data });
    }

    const matches = Array.from(merged.values()).sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
    return res.json({ ok: true, matches });
  } catch (err) {
    console.error('Error fetching matches:', err);
    return res.status(500).json({ error: 'Could not load matched cases.' });
  }
});

// GET /api/matches/:matchId/messages — Fetch private messages strictly for the matched pair (>85%)
app.get('/api/matches/:matchId/messages', requireVitStudent, async (req, res) => {
  try {
    const { matchId } = req.params;
    const matchRef = db.collection('matches').doc(matchId);
    const matchSnap = await matchRef.get();
    if (!matchSnap.exists) {
      return res.status(404).json({ error: 'Match not found.' });
    }
    const match = matchSnap.data();
    const isOwner = match.lostOwnerId === req.student.uid;
    const isFinder = match.finderId === req.student.uid;
    if (!isOwner && !isFinder) {
      return res.status(403).json({ error: 'Forbidden: Only the matched owner and finder can view these messages.' });
    }
    if (!meetsMatchThreshold(match.score)) {
      return res.status(403).json({ error: 'Match does not meet the strict >85% verification threshold.' });
    }
    if (match.status !== 'active' && match.status !== 'resolved') {
      return res.status(403).json({ error: 'This match is not accessible.' });
    }
    const snap = await matchRef.collection('messages').get();
    const messages = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
    return res.json({ ok: true, messages });
  } catch (err) {
    console.error('Error fetching match messages:', err);
    return res.status(500).json({ error: 'Could not load messages.' });
  }
});

// POST /api/matches/:matchId/messages — Private handoff message strictly between owner and finder
app.post('/api/matches/:matchId/messages', requireVitStudent, async (req, res) => {
  try {
    const { matchId } = req.params;
    const text = cleanMultiline(req.body?.text, 1000);
    if (!text) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
    }

    const matchRef = db.collection('matches').doc(matchId);
    const matchSnap = await matchRef.get();
    if (!matchSnap.exists) {
      return res.status(404).json({ error: 'Match not found.' });
    }
    const match = matchSnap.data();
    const isOwner = match.lostOwnerId === req.student.uid;
    const isFinder = match.finderId === req.student.uid;
    if (!isOwner && !isFinder) {
      return res.status(403).json({ error: 'Forbidden: Only the matched owner and finder can message on this case.' });
    }
    if (!meetsMatchThreshold(match.score)) {
      return res.status(403).json({ error: 'Match does not meet the strict >85% verification threshold.' });
    }
    if (match.status !== 'active' && match.status !== 'resolved') {
      return res.status(400).json({ error: 'This match is no longer active for messaging.' });
    }

    const now = new Date().toISOString();
    const msgRef = matchRef.collection('messages').doc();
    const msgDoc = {
      senderId: req.student.uid,
      senderName: req.student.displayName,
      senderRole: isOwner ? 'owner' : 'finder',
      text,
      participantIds: match.participantIds,
      createdAt: now,
    };

    await msgRef.set(msgDoc);
    return res.status(201).json({ ok: true, message: { id: msgRef.id, ...msgDoc } });
  } catch (err) {
    console.error('Error sending match message:', err);
    return res.status(500).json({ error: 'Could not send message.' });
  }
});

// POST /api/matches/:matchId/resolve — Confirm handoff returned (both participants can confirm)
app.post('/api/matches/:matchId/resolve', requireVitStudent, async (req, res) => {
  try {
    const { matchId } = req.params;
    const matchRef = db.collection('matches').doc(matchId);
    const matchSnap = await matchRef.get();
    if (!matchSnap.exists) {
      return res.status(404).json({ error: 'Match not found.' });
    }
    const match = matchSnap.data();
    const isOwner = match.lostOwnerId === req.student.uid;
    const isFinder = match.finderId === req.student.uid;
    if (!isOwner && !isFinder) {
      return res.status(403).json({ error: 'Forbidden: Only matched participants can update this case.' });
    }
    if (!meetsMatchThreshold(match.score)) {
      return res.status(403).json({ error: 'Match does not meet the strict >85% verification threshold.' });
    }
    if (match.status !== 'active') {
      return res.status(400).json({ error: `Cannot resolve a match that is already ${match.status}.` });
    }

    const now = new Date().toISOString();
    const ownerConfirmed = isOwner ? true : Boolean(match.ownerConfirmed);
    const finderConfirmed = isFinder ? true : Boolean(match.finderConfirmed);
    const fullyResolved = ownerConfirmed && finderConfirmed;

    const batch = db.batch();
    batch.update(matchRef, {
      ownerConfirmed,
      finderConfirmed,
      status: fullyResolved ? 'resolved' : 'active',
      updatedAt: now,
    });

    if (fullyResolved) {
      batch.update(db.collection('reports').doc(match.lostReportId), {
        status: 'resolved',
        updatedAt: now,
      });
      batch.update(db.collection('reports').doc(match.foundReportId), {
        status: 'resolved',
        updatedAt: now,
      });
    }

    await batch.commit();
    return res.json({ ok: true, status: fullyResolved ? 'resolved' : 'active', ownerConfirmed, finderConfirmed });
  } catch (err) {
    console.error('Error resolving match:', err);
    return res.status(500).json({ error: 'Could not update match status.' });
  }
});

// POST /api/matches/:matchId/dismiss — Reject false positive and reopen both reports for future AI matching
app.post('/api/matches/:matchId/dismiss', requireVitStudent, async (req, res) => {
  try {
    const { matchId } = req.params;
    const matchRef = db.collection('matches').doc(matchId);
    const matchSnap = await matchRef.get();
    if (!matchSnap.exists) {
      return res.status(404).json({ error: 'Match not found.' });
    }
    const match = matchSnap.data();
    const isOwner = match.lostOwnerId === req.student.uid;
    const isFinder = match.finderId === req.student.uid;
    if (!isOwner && !isFinder) {
      return res.status(403).json({ error: 'Forbidden: Only matched participants can dismiss this match.' });
    }
    if (!meetsMatchThreshold(match.score)) {
      return res.status(403).json({ error: 'Match does not meet the strict >85% verification threshold.' });
    }
    if (match.status !== 'active') {
      return res.status(400).json({ error: `Cannot dismiss a match that is already ${match.status}.` });
    }

    const now = new Date().toISOString();
    const batch = db.batch();
    batch.update(matchRef, {
      status: 'dismissed',
      dismissedBy: req.student.uid,
      updatedAt: now,
    });

    const lostRef = db.collection('reports').doc(match.lostReportId);
    const foundRef = db.collection('reports').doc(match.foundReportId);
    const [lostSnap, foundSnap] = await Promise.all([lostRef.get(), foundRef.get()]);

    if (lostSnap.exists && lostSnap.data().status !== 'resolved') {
      const nextCount = Math.max(0, (lostSnap.data().matchedCount || 1) - 1);
      batch.update(lostRef, {
        status: nextCount === 0 ? 'open' : 'matched',
        matchedCount: nextCount,
        updatedAt: now,
      });
    }
    if (foundSnap.exists && foundSnap.data().status !== 'resolved') {
      const nextCount = Math.max(0, (foundSnap.data().matchedCount || 1) - 1);
      batch.update(foundRef, {
        status: nextCount === 0 ? 'open' : 'matched',
        matchedCount: nextCount,
        updatedAt: now,
      });
    }

    await batch.commit();
    return res.json({ ok: true, status: 'dismissed' });
  } catch (err) {
    console.error('Error dismissing match:', err);
    return res.status(500).json({ error: 'Could not dismiss match.' });
  }
});

// POST /api/notifications/:notifId/read — Mark notification read
app.post('/api/notifications/:notifId/read', requireVitStudent, async (req, res) => {
  try {
    const { notifId } = req.params;
    const notifRef = db.collection('notifications').doc(notifId);
    const snap = await notifRef.get();
    if (!snap.exists) return res.status(404).json({ error: 'Notification not found.' });
    if (snap.data().recipientId !== req.student.uid) {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    await notifRef.update({ read: true });
    return res.json({ ok: true });
  } catch (err) {
    console.error('Error marking notification read:', err);
    return res.status(500).json({ error: 'Could not update notification.' });
  }
});

// Serve built Vite SPA
const distDir = path.join(__dirname, 'dist');
app.use(express.static(distDir, { index: false }));

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API route not found.' });
  }
  const indexHtml = path.join(distDir, 'index.html');
  if (fs.existsSync(indexHtml)) {
    return res.sendFile(indexHtml);
  }
  return res.status(503).send('Application build not found. Run npm run build first.');
});

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(port, host, () => {
  console.log(`VIT Find server listening at http://localhost:${port}`);
});
