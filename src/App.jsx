import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  ShieldCheck,
  Bell,
  BellRing,
  LogOut,
  Search,
  PackageCheck,
  Sparkles,
  FileText,
  Lock,
  MapPin,
  Calendar,
  Trash2,
  RefreshCw,
  CheckCircle2,
  EyeOff,
  Mail,
  MessageSquare,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError } from './firebase.js';
import {
  syncStudentProfile,
  scanReportMatches,
  deleteReport,
  markNotificationRead,
  fetchMatches,
} from './api.js';
import {
  registerServiceWorker,
  getNotificationPermission,
  requestDeviceNotificationPermission,
  playNotificationChime,
  showDeviceNotification,
} from './deviceNotify.js';
import { isValidVitEmail, extractPrnFromEmail } from '../lib/validation.js';
import LoginView from './components/LoginView.jsx';
import ReportForm from './components/ReportForm.jsx';
import MatchDetailModal from './components/MatchDetailModal.jsx';
import MessagesView from './components/MessagesView.jsx';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');
  const [showOpenExternal, setShowOpenExternal] = useState(() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  });

  const [reports, setReports] = useState([]);
  const [matches, setMatches] = useState([]);
  const [notifications, setNotifications] = useState([]);

  const [activeTab, setActiveTab] = useState('dashboard');
  const [reportFilter, setReportFilter] = useState('all');
  const [selectedMatchId, setSelectedMatchId] = useState(null);
  const [activeChatMatchId, setActiveChatMatchId] = useState(null);
  const [scanningId, setScanningId] = useState(null);
  const [toast, setToast] = useState(null);

  const [deviceAlertPerm, setDeviceAlertPerm] = useState(() => getNotificationPermission());
  const [soundEnabled, setSoundEnabled] = useState(() => {
    try {
      return localStorage.getItem('vitfind_sound') !== 'off';
    } catch {
      return true;
    }
  });
  const [unreadMessagesByMatch, setUnreadMessagesByMatch] = useState({});

  const activeViewRef = useRef({ activeTab: 'dashboard', activeChatMatchId: null, selectedMatchId: null });
  const soundEnabledRef = useRef(soundEnabled);
  const seenNotifIdsRef = useRef(null);
  const seenMsgIdsByMatchRef = useRef(new Map());

  useEffect(() => {
    activeViewRef.current = { activeTab, activeChatMatchId, selectedMatchId };
  }, [activeTab, activeChatMatchId, selectedMatchId]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    try {
      localStorage.setItem('vitfind_sound', soundEnabled ? 'on' : 'off');
    } catch {
      // Ignore storage errors
    }
  }, [soundEnabled]);

  // Redirect 127.0.0.1 to localhost so Firebase Google Auth works cleanly
  useEffect(() => {
    try {
      const standaloneUrl = new URL(window.location.href);
      if (standaloneUrl.hostname === '127.0.0.1') {
        standaloneUrl.hostname = 'localhost';
        window.location.replace(standaloneUrl.toString());
      }
    } catch {
      // Ignore URL parse issues
    }
  }, []);

  // Auth listener & strictly scoped Firestore real-time listeners
  useEffect(() => {
    let unsubReports = null;
    let unsubLostMatches = null;
    let unsubFoundMatches = null;
    let unsubNotifs = null;

    const cleanupData = () => {
      unsubReports?.();
      unsubLostMatches?.();
      unsubFoundMatches?.();
      unsubNotifs?.();
      unsubReports = null;
      unsubLostMatches = null;
      unsubFoundMatches = null;
      unsubNotifs = null;
      setReports([]);
      setMatches([]);
      setNotifications([]);
    };

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      cleanupData();
      if (!fbUser) {
        setUser(null);
        setAuthReady(true);
        return;
      }

      if (!fbUser.email || !fbUser.emailVerified || !isValidVitEmail(fbUser.email)) {
        const rejectedEmail = fbUser.email || 'this account';
        await signOut(auth);
        setAuthError(
          `Access denied for ${rejectedEmail}. Please sign in with a verified VIT Pune email matching firstname.prn@vit.edu.`
        );
        setUser(null);
        setAuthReady(true);
        return;
      }

      setAuthError('');
      setUser(fbUser);
      setAuthReady(true);

      // Sync student profile on backend
      try {
        await syncStudentProfile();
      } catch (err) {
        console.error('Profile sync warning:', err.message);
      }

      // 1. Only this student's own private reports
      const reportsQ = query(
        collection(db, 'reports'),
        where('ownerId', '==', fbUser.uid)
      );
      unsubReports = onSnapshot(
        reportsQ,
        (snap) => {
          const rows = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setReports(rows);
        },
        (err) => handleFirestoreError(err, 'list', 'reports')
      );

      // 2. Only matches where this student is the lost owner OR finder, strictly >85%, and not dismissed
      let lostMatchesMap = new Map();
      let foundMatchesMap = new Map();
      const publishMatches = () => {
        const merged = new Map([...lostMatchesMap, ...foundMatchesMap]);
        const rows = Array.from(merged.values()).sort((a, b) =>
          (b.createdAt || '').localeCompare(a.createdAt || '')
        );
        setMatches(rows);
      };

      const hydrateMatchesFromServer = async () => {
        try {
          const res = await fetchMatches();
          if (Array.isArray(res.matches)) {
            lostMatchesMap = new Map(
              res.matches.filter((m) => m.lostOwnerId === fbUser.uid).map((m) => [m.id, m])
            );
            foundMatchesMap = new Map(
              res.matches.filter((m) => m.finderId === fbUser.uid).map((m) => [m.id, m])
            );
            publishMatches();
          }
        } catch (err) {
          console.error('Match fetch fallback error:', err.message);
        }
      };

      // Immediately hydrate matches via authenticated server endpoint
      hydrateMatchesFromServer();

      const lostMatchesQ = query(
        collection(db, 'matches'),
        where('lostOwnerId', '==', fbUser.uid),
        where('score', '>', 85),
        where('status', 'in', ['active', 'resolved'])
      );
      unsubLostMatches = onSnapshot(
        lostMatchesQ,
        (snap) => {
          lostMatchesMap = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
          publishMatches();
        },
        (err) => {
          handleFirestoreError(err, 'list', 'matches');
          hydrateMatchesFromServer();
        }
      );

      const foundMatchesQ = query(
        collection(db, 'matches'),
        where('finderId', '==', fbUser.uid),
        where('score', '>', 85),
        where('status', 'in', ['active', 'resolved'])
      );
      unsubFoundMatches = onSnapshot(
        foundMatchesQ,
        (snap) => {
          foundMatchesMap = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
          publishMatches();
        },
        (err) => {
          handleFirestoreError(err, 'list', 'matches');
          hydrateMatchesFromServer();
        }
      );

      // 3. Only this student's private role-based notifications
      const notifsQ = query(
        collection(db, 'notifications'),
        where('recipientId', '==', fbUser.uid)
      );
      unsubNotifs = onSnapshot(
        notifsQ,
        (snap) => {
          const rows = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          if (seenNotifIdsRef.current === null) {
            seenNotifIdsRef.current = new Set(rows.map((r) => r.id));
          } else {
            for (const row of rows) {
              if (!seenNotifIdsRef.current.has(row.id)) {
                seenNotifIdsRef.current.add(row.id);
                if (!row.read) {
                  if (soundEnabledRef.current) playNotificationChime();
                  showDeviceNotification({
                    title: 'VIT Find — New >85% Match!',
                    body: row.title,
                    tag: `match-${row.matchId}`,
                    matchId: row.matchId,
                    target: 'match',
                    onClickFallback: ({ matchId }) => {
                      if (matchId) {
                        setSelectedMatchId(matchId);
                        setActiveTab('dashboard');
                      }
                    },
                  });
                  setToast({ message: `New match: ${row.title}`, type: 'success', matchId: row.matchId, target: 'match' });
                }
              }
            }
          }
          setNotifications(rows);
        },
        (err) => handleFirestoreError(err, 'list', 'notifications')
      );
    });

    return () => {
      seenNotifIdsRef.current = null;
      seenMsgIdsByMatchRef.current.clear();
      setUnreadMessagesByMatch({});
      cleanupData();
      unsubAuth();
    };
  }, []);

  // Register Service Worker & handle clicks on native device pop-ups
  useEffect(() => {
    registerServiceWorker();
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return undefined;
    const onSwMessage = (event) => {
      const data = event?.data;
      if (data?.type !== 'VIT_FIND_NOTIFICATION_CLICK') return;
      if (data.matchId) {
        if (data.target === 'match') {
          setSelectedMatchId(data.matchId);
          setActiveTab('dashboard');
        } else {
          setActiveChatMatchId(data.matchId);
          setActiveTab('messages');
          setUnreadMessagesByMatch((prev) => {
            if (!prev[data.matchId]) return prev;
            const next = { ...prev };
            delete next[data.matchId];
            return next;
          });
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, []);

  // Global real-time message watcher across ALL active/resolved matches for WhatsApp-style device alerts
  useEffect(() => {
    if (!user || matches.length === 0) return undefined;
    const unsubs = [];

    for (const m of matches) {
      if (m.status !== 'active' && m.status !== 'resolved') continue;
      const q = query(
        collection(db, 'matches', m.id, 'messages'),
        where('participantIds', 'array-contains', user.uid)
      );
      const unsub = onSnapshot(
        q,
        (snap) => {
          const seenMap = seenMsgIdsByMatchRef.current;
          if (!seenMap.has(m.id)) {
            seenMap.set(m.id, new Set(snap.docs.map((d) => d.id)));
            return;
          }
          const seenSet = seenMap.get(m.id);
          for (const change of snap.docChanges()) {
            if (change.type !== 'added') continue;
            const msgId = change.doc.id;
            if (seenSet.has(msgId)) continue;
            seenSet.add(msgId);
            const msg = change.doc.data();
            // Never alert for messages sent by myself
            if (msg.senderId === user.uid) continue;

            const view = activeViewRef.current;
            const isViewingThisChat =
              !document.hidden &&
              ((view.activeTab === 'messages' && view.activeChatMatchId === m.id) ||
                view.selectedMatchId === m.id);

            if (!isViewingThisChat) {
              setUnreadMessagesByMatch((prev) => ({
                ...prev,
                [m.id]: (prev[m.id] || 0) + 1,
              }));
              if (soundEnabledRef.current) playNotificationChime();
              const isOwner = m.lostOwnerId === user.uid;
              const itemTitle = isOwner ? m.lostSummary?.title : m.foundSummary?.title;
              const preview = (msg.text || '').slice(0, 110);
              showDeviceNotification({
                title: `${msg.senderName || 'Matched Student'} (${itemTitle || 'VIT Find'})`,
                body: preview,
                tag: `chat-${m.id}`,
                matchId: m.id,
                target: 'chat',
                onClickFallback: ({ matchId }) => {
                  if (matchId) {
                    setActiveChatMatchId(matchId);
                    setActiveTab('messages');
                    setUnreadMessagesByMatch((prev) => {
                      const next = { ...prev };
                      delete next[matchId];
                      return next;
                    });
                  }
                },
              });
              setToast({
                message: `New message from ${msg.senderName || 'matched student'}: "${preview}"`,
                type: 'info',
                matchId: m.id,
                target: 'chat',
              });
            }
          }
        },
        () => {
          // Listener failures are handled gracefully inside PrivateChatBox via server fallback
        }
      );
      unsubs.push(unsub);
    }

    return () => {
      for (const u of unsubs) u();
    };
  }, [user, matches]);

  // Support deep link from email or device notification (#match-<id> or #chat-<id>)
  useEffect(() => {
    const hash = window.location.hash || '';
    if (matches.length === 0) return;
    if (hash.startsWith('#match-')) {
      const targetId = hash.slice(7);
      if (matches.some((m) => m.id === targetId)) {
        setSelectedMatchId(targetId);
      }
    } else if (hash.startsWith('#chat-')) {
      const targetId = hash.slice(6);
      if (matches.some((m) => m.id === targetId)) {
        setActiveChatMatchId(targetId);
        setActiveTab('messages');
        setUnreadMessagesByMatch((prev) => {
          if (!prev[targetId]) return prev;
          const next = { ...prev };
          delete next[targetId];
          return next;
        });
      }
    }
  }, [matches]);

  function showToast(message, type = 'info') {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4800);
  }

  async function handleEnableDeviceAlerts() {
    const perm = await requestDeviceNotificationPermission();
    setDeviceAlertPerm(perm);
    if (perm === 'granted') {
      if (soundEnabledRef.current) playNotificationChime();
      await showDeviceNotification({
        title: 'VIT Find — Device Alerts Enabled!',
        body: 'You will get instant pop-ups here whenever a matched student messages you.',
        tag: 'vit-find-welcome',
      });
      showToast('Device pop-up alerts enabled!', 'success');
    } else if (perm === 'denied') {
      showToast('Notifications were blocked in browser settings.', 'error');
    }
  }

  async function handleTestDeviceAlert() {
    if (soundEnabledRef.current) playNotificationChime();
    const ok = await showDeviceNotification({
      title: 'VIT Find — Test Device Alert',
      body: 'WhatsApp-style pop-up notifications are working on this device!',
      tag: 'vit-find-test',
      matchId: activeChatMatchId || matches[0]?.id || null,
      target: 'chat',
    });
    if (!ok) {
      showToast('Please allow notifications in your browser settings first.', 'error');
    } else {
      showToast('Test pop-up sent! Native device alerts are working on this browser.', 'success');
    }
  }

  const handleActiveChatChange = useCallback((matchId) => {
    setActiveChatMatchId(matchId);
    setUnreadMessagesByMatch((prev) => {
      if (!prev[matchId]) return prev;
      const next = { ...prev };
      delete next[matchId];
      return next;
    });
  }, []);

  async function handleSignIn() {
    setSigningIn(true);
    setAuthError('');
    try {
      const standaloneUrl = new URL(window.location.href);
      if (standaloneUrl.hostname === '127.0.0.1') {
        standaloneUrl.hostname = 'localhost';
        window.location.replace(standaloneUrl.toString());
        return;
      }
      const cred = await signInWithPopup(auth, googleProvider);
      if (!cred.user?.emailVerified || !isValidVitEmail(cred.user?.email || '')) {
        const badEmail = cred.user?.email || 'that account';
        await signOut(auth);
        setAuthError(
          `Access restricted to verified VIT Pune student emails matching firstname.prn@vit.edu. (${badEmail} is not allowed.)`
        );
      }
    } catch (err) {
      const code = err?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/unauthorized-domain'
      ) {
        setShowOpenExternal(true);
        setAuthError(
          code === 'auth/unauthorized-domain'
            ? 'This preview domain is not yet authorized for sign-in. Open the site in a new browser tab or wait a minute and retry.'
            : 'The sign-in popup was blocked or closed. Please allow popups or open this website in a browser tab.'
        );
      } else {
        setAuthError(err?.message || 'Sign-in failed. Please try again.');
      }
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    setSelectedMatchId(null);
    await signOut(auth);
    setActiveTab('dashboard');
  }

  async function refreshMatches() {
    try {
      const res = await fetchMatches();
      if (Array.isArray(res.matches)) {
        setMatches(res.matches);
      }
    } catch {
      // Keep existing state on transient error
    }
  }

  async function handleScan(reportId) {
    setScanningId(reportId);
    try {
      const res = await scanReportMatches(reportId);
      if (res.matchesFound > 0) {
        await refreshMatches();
        showToast(`Found ${res.matchesFound} new match${res.matchesFound > 1 ? 'es' : ''} above 85%! Both students were alerted.`, 'success');
      } else {
        showToast('Scan complete — no opposite report scored above 85% yet.', 'info');
      }
    } catch (err) {
      showToast(err.message || 'Scan failed.', 'error');
    } finally {
      setScanningId(null);
    }
  }

  async function handleDelete(reportId) {
    if (!window.confirm('Delete this private report permanently?')) return;
    try {
      await deleteReport(reportId);
      showToast('Report deleted.', 'info');
    } catch (err) {
      showToast(err.message || 'Could not delete report.', 'error');
    }
  }

  async function handleOpenNotif(notif) {
    if (!notif.read) {
      markNotificationRead(notif.id).catch(() => {});
    }
    if (!matches.some((m) => m.id === notif.matchId)) {
      await refreshMatches();
    }
    setSelectedMatchId(notif.matchId);
    setActiveTab('dashboard');
  }

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const totalUnreadMessages = useMemo(
    () => Object.values(unreadMessagesByMatch).reduce((sum, n) => sum + n, 0),
    [unreadMessagesByMatch]
  );

  useEffect(() => {
    const total = unreadCount + totalUnreadMessages;
    document.title =
      total > 0
        ? `(${total}) VIT Find — New Alert`
        : 'VIT Find — Private Campus Lost & Found | VIT Pune';
  }, [unreadCount, totalUnreadMessages]);

  const activeReportsCount = useMemo(
    () => reports.filter((r) => r.status !== 'resolved').length,
    [reports]
  );

  const resolvedCount = useMemo(
    () => matches.filter((m) => m.status === 'resolved').length,
    [matches]
  );

  const filteredReports = useMemo(() => {
    if (reportFilter === 'all') return reports;
    if (reportFilter === 'lost' || reportFilter === 'found') {
      return reports.filter((r) => r.type === reportFilter);
    }
    return reports.filter((r) => r.status === reportFilter);
  }, [reports, reportFilter]);

  const selectedMatch = useMemo(
    () => matches.find((m) => m.id === selectedMatchId) || null,
    [matches, selectedMatchId]
  );

  if (!authReady) {
    return (
      <div className="boot-screen">
        <div className="spinner" />
        <div>Loading VIT Find…</div>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        onSignIn={handleSignIn}
        signingIn={signingIn}
        errorMessage={authError}
        showOpenExternal={showOpenExternal}
      />
    );
  }

  const prn = extractPrnFromEmail(user.email);
  const initials = (user.displayName || user.email || 'V')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-mark">
            <div className="brand-icon">
              <ShieldCheck size={20} />
            </div>
            <div>
              <div className="brand-name">VIT Find</div>
              <div className="brand-sub">VIT Pune • Private Lost &amp; Found</div>
            </div>
          </div>

          <div className="user-cluster">
            <div className="student-chip">
              <div className="student-avatar">
                {user.photoURL ? <img src={user.photoURL} alt="" /> : initials}
              </div>
              <div className="student-meta">
                <strong>{user.displayName || 'VIT Student'}</strong>
                <span>{user.email} {prn ? `• PRN ${prn}` : ''}</span>
              </div>
            </div>

            {deviceAlertPerm !== 'unsupported' && (
              <button
                type="button"
                className={`alert-pill-btn ${
                  deviceAlertPerm === 'granted'
                    ? 'on'
                    : deviceAlertPerm === 'denied'
                      ? 'blocked'
                      : ''
                }`}
                onClick={deviceAlertPerm === 'granted' ? handleTestDeviceAlert : handleEnableDeviceAlerts}
                title={
                  deviceAlertPerm === 'granted'
                    ? 'Pop-up notifications ON — click to send a test pop-up'
                    : deviceAlertPerm === 'denied'
                      ? 'Notifications are blocked in your browser site settings'
                      : 'Click to turn on device pop-up notifications'
                }
                aria-label="Device pop-up notifications"
              >
                <BellRing size={16} />
                <span className="alert-pill-label">
                  {deviceAlertPerm === 'granted'
                    ? 'Pop-Ups ON'
                    : deviceAlertPerm === 'denied'
                      ? 'Pop-Ups Blocked'
                      : 'Enable Pop-Ups'}
                </span>
              </button>
            )}

            <button
              type="button"
              className="icon-btn"
              onClick={() => setSoundEnabled((prev) => !prev)}
              title={soundEnabled ? 'Mute notification sound' : 'Unmute notification sound'}
              aria-label={soundEnabled ? 'Mute notification sound' : 'Unmute notification sound'}
            >
              {soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={() => setActiveTab('notifications')}
              aria-label="Notifications"
            >
              <Bell size={18} />
              {unreadCount > 0 && <span className="badge-dot">{unreadCount}</span>}
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={handleSignOut}
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </header>

      <main className="container">
        {/* Privacy Guarantee Strip */}
        <div className="privacy-strip">
          <div className="privacy-strip-left">
            <div className="privacy-strip-icon">
              <EyeOff size={20} />
            </div>
            <div>
              <h2>Zero Public Feed — Anti-Fake-Claim Mode Active</h2>
              <p>
                Nobody else on campus can browse your reports. Only when AI matches a Lost and Found report strictly above 85% are the two verified students alerted.
              </p>
            </div>
          </div>
          <div className="threshold-pill">AI Match Gate: &gt; 85%</div>
        </div>

        {activeTab !== 'messages' && deviceAlertPerm !== 'unsupported' && deviceAlertPerm !== 'granted' && (
          <div className="device-alert-bar">
            <div className="device-alert-bar-left">
              <BellRing size={20} color="#1e3a8a" style={{ flexShrink: 0 }} />
              <div>
                <strong>Turn on pop-up notifications on this device</strong>
                <span>
                  {deviceAlertPerm === 'denied'
                    ? 'Pop-ups are currently blocked. Click the lock/site icon in your browser address bar → Notifications → Allow, then reload.'
                    : 'Get instant WhatsApp-style pop-ups and a sound chime whenever you get a new >85% match or chat message—even if this tab is minimized.'}
                </span>
              </div>
            </div>
            {deviceAlertPerm === 'default' && (
              <button type="button" className="btn btn-primary btn-sm" onClick={handleEnableDeviceAlerts}>
                <BellRing size={14} /> Enable Pop-Up Alerts
              </button>
            )}
          </div>
        )}

        {/* Private KPI Cards */}
        <section className="stats-grid">
          <div className="stat-card">
            <div>
              <div className="stat-label">My Open Reports</div>
              <div className="stat-value">{activeReportsCount}</div>
            </div>
            <div className="stat-icon stat-amber">
              <FileText size={20} />
            </div>
          </div>
          <div className="stat-card">
            <div>
              <div className="stat-label">Matches (&gt; 85%)</div>
              <div className="stat-value">{matches.length}</div>
            </div>
            <div className="stat-icon stat-blue">
              <Sparkles size={20} />
            </div>
          </div>
          <div className="stat-card">
            <div>
              <div className="stat-label">Unread Alerts</div>
              <div className="stat-value">{unreadCount}</div>
            </div>
            <div className="stat-icon stat-slate">
              <Bell size={20} />
            </div>
          </div>
          <div className="stat-card">
            <div>
              <div className="stat-label">Returned Items</div>
              <div className="stat-value">{resolvedCount}</div>
            </div>
            <div className="stat-icon stat-emerald">
              <CheckCircle2 size={20} />
            </div>
          </div>
        </section>

        {/* Primary Tabs */}
        <nav className="tabs-bar" aria-label="Primary">
          <button
            type="button"
            className={`tab-btn ${activeTab === 'dashboard' ? 'active' : ''}`}
            onClick={() => setActiveTab('dashboard')}
          >
            <ShieldCheck size={16} /> My Cases
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'lost' ? 'active-lost' : ''}`}
            onClick={() => setActiveTab('lost')}
          >
            <Search size={16} /> Report Lost
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'found' ? 'active-found' : ''}`}
            onClick={() => setActiveTab('found')}
          >
            <PackageCheck size={16} /> Report Found
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'messages' ? 'active' : ''}`}
            onClick={() => setActiveTab('messages')}
          >
            <MessageSquare size={16} /> Messages{' '}
            {totalUnreadMessages > 0 ? (
              <span className="tab-unread-badge">{totalUnreadMessages}</span>
            ) : matches.length > 0 ? (
              `(${matches.length})`
            ) : (
              ''
            )}
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'notifications' ? 'active' : ''}`}
            onClick={() => setActiveTab('notifications')}
          >
            <Bell size={16} /> Alerts {unreadCount > 0 ? `(${unreadCount})` : ''}
          </button>
        </nav>

        {activeTab === 'messages' && (
          <MessagesView
            matches={matches}
            currentUser={user}
            initialMatchId={activeChatMatchId}
            unreadCounts={unreadMessagesByMatch}
            onActiveMatchChange={handleActiveChatChange}
            deviceAlertPerm={deviceAlertPerm}
            onEnableDeviceAlerts={handleEnableDeviceAlerts}
            onTestDeviceAlert={handleTestDeviceAlert}
            onOpenMatchDetails={(matchId) => setSelectedMatchId(matchId)}
          />
        )}

        {activeTab === 'dashboard' && (
          <>
            {/* Private Matches Section */}
            <section className="section-block">
              <div className="section-header">
                <h3>
                  <Sparkles size={18} color="#059669" /> Private Matches (&gt; 85%)
                </h3>
                <span className="pill pill-private">
                  <Lock size={11} /> Only paired students can view
                </span>
              </div>

              {matches.length === 0 ? (
                <div className="empty-state">
                  <ShieldCheck size={30} color="#94a3b8" />
                  <h4>No matches above 85% yet</h4>
                  <p>
                    Whenever a lost report and a found report match with strictly more than 85% AI confidence, both students automatically receive role-based emails and unlock a private contact thread here.
                  </p>
                  <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-amber btn-sm" onClick={() => setActiveTab('lost')}>
                      <Search size={14} /> Report Lost Item
                    </button>
                    <button type="button" className="btn btn-emerald btn-sm" onClick={() => setActiveTab('found')}>
                      <PackageCheck size={14} /> Report Found Item
                    </button>
                  </div>
                </div>
              ) : (
                <div className="cards-grid">
                  {matches.map((m) => {
                    const isOwner = m.lostOwnerId === user.uid;
                    const partnerName = isOwner ? m.finderName : m.lostOwnerName;
                    const partnerEmail = isOwner ? m.finderEmail : m.lostOwnerEmail;
                    const title = isOwner ? m.lostSummary?.title : m.foundSummary?.title;
                    return (
                      <article key={m.id} className={`match-card ${m.status === 'resolved' ? 'resolved' : ''}`}>
                        <div className="match-top">
                          <div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                              <span className={`pill ${isOwner ? 'pill-lost' : 'pill-found'}`}>
                                Your Role: {isOwner ? 'Owner' : 'Finder'}
                              </span>
                              <span className={`pill ${m.status === 'resolved' ? 'pill-resolved' : 'pill-matched'}`}>
                                {m.status === 'resolved' ? 'Returned' : 'Active Match'}
                              </span>
                            </div>
                            <h4 style={{ fontSize: '1.05rem', fontWeight: 700 }}>{title}</h4>
                          </div>
                          <div className="score-badge">{m.score}%</div>
                        </div>

                        <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ink-secondary)' }}>
                          {m.matchReason}
                        </p>

                        <div className="meta-row">
                          <span><Mail size={13} /> {partnerName} ({partnerEmail})</span>
                        </div>

                        <div className="card-actions">
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => {
                              setActiveChatMatchId(m.id);
                              setActiveTab('messages');
                            }}
                          >
                            <MessageSquare size={14} /> Open Chat
                          </button>
                          <button
                            type="button"
                            className="btn btn-emerald btn-sm"
                            onClick={() => setSelectedMatchId(m.id)}
                          >
                            Match Details
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* My Private Reports Section */}
            <section className="section-block">
              <div className="section-header" style={{ flexWrap: 'wrap' }}>
                <h3>
                  <FileText size={18} color="#1e3a8a" /> My Private Reports
                </h3>
                <div className="filter-pills">
                  {['all', 'lost', 'found', 'open', 'matched', 'resolved'].map((f) => (
                    <button
                      key={f}
                      type="button"
                      className={`filter-pill ${reportFilter === f ? 'active' : ''}`}
                      onClick={() => setReportFilter(f)}
                    >
                      {f.charAt(0).toUpperCase() + f.slice(1)}
                    </button>
                  ))}
                </div>
              </div>

              {filteredReports.length === 0 ? (
                <div className="empty-state">
                  <FileText size={30} color="#94a3b8" />
                  <h4>{reports.length === 0 ? 'You have not submitted any reports yet' : 'No reports match this filter'}</h4>
                  <p>
                    {reports.length === 0
                      ? 'Submit a lost or found item report privately. Other students can never view your report directly.'
                      : 'Switch filters above to see your other private reports.'}
                  </p>
                </div>
              ) : (
                <div className="cards-grid">
                  {filteredReports.map((r) => (
                    <article key={r.id} className="report-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          <span className={`pill ${r.type === 'lost' ? 'pill-lost' : 'pill-found'}`}>
                            {r.type}
                          </span>
                          <span className={`pill pill-${r.status}`}>
                            {r.status}
                          </span>
                        </div>
                        <span className="pill pill-private">
                          <Lock size={11} /> Private
                        </span>
                      </div>

                      <div>
                        <h4 style={{ fontSize: '1.03rem', fontWeight: 700, marginBottom: 4 }}>{r.title}</h4>
                        <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
                          {r.description}
                        </p>
                      </div>

                      {r.photoDataUrl && (
                        <img
                          src={r.photoDataUrl}
                          alt={`Attached photo for ${r.title}`}
                          className="report-photo-thumb"
                        />
                      )}

                      <div className="meta-row">
                        <span><strong>Category:</strong> {r.category}</span>
                        <span><strong>Color:</strong> {r.color}</span>
                        {r.brand && <span><strong>Brand:</strong> {r.brand}</span>}
                      </div>

                      <div className="meta-row">
                        <span><MapPin size={13} /> {r.campusLocation}</span>
                        <span><Calendar size={13} /> {r.eventDate}</span>
                      </div>

                      <div className="secret-preview">
                        <strong>Private mark (visible only to you):</strong> {r.uniqueMark}
                      </div>

                      <div className="card-actions">
                        {r.status !== 'resolved' && (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => handleScan(r.id)}
                            disabled={scanningId === r.id}
                          >
                            <RefreshCw size={14} className={scanningId === r.id ? 'spin' : ''} />
                            {scanningId === r.id ? 'Scanning…' : 'Re-Scan Matches'}
                          </button>
                        )}
                        {r.status !== 'matched' && (
                          <button
                            type="button"
                            className="btn btn-danger-outline btn-sm"
                            onClick={() => handleDelete(r.id)}
                          >
                            <Trash2 size={14} /> Delete
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {activeTab === 'lost' && (
          <ReportForm
            type="lost"
            onSubmitted={async (res) => {
              if (res.matchesFound > 0) {
                await refreshMatches();
                setSelectedMatchId(res.matches[0].id);
                setActiveTab('dashboard');
              }
            }}
          />
        )}

        {activeTab === 'found' && (
          <ReportForm
            type="found"
            onSubmitted={async (res) => {
              if (res.matchesFound > 0) {
                await refreshMatches();
                setSelectedMatchId(res.matches[0].id);
                setActiveTab('dashboard');
              }
            }}
          />
        )}

        {activeTab === 'notifications' && (
          <section className="section-block">
            <div className="section-header">
              <h3>
                <Bell size={18} color="#1e3a8a" /> My Role-Based Alerts
              </h3>
            </div>
            {notifications.length === 0 ? (
              <div className="empty-state">
                <Bell size={30} color="#94a3b8" />
                <h4>No match alerts yet</h4>
                <p>
                  You'll receive private role-based alerts here (and by email) whenever an item matches strictly above 85%.
                </p>
              </div>
            ) : (
              <div className="notif-list">
                {notifications.map((n) => (
                  <div key={n.id} className={`notif-card ${!n.read ? 'unread' : ''}`}>
                    <div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                        <span className={`pill ${n.role === 'owner' ? 'pill-lost' : 'pill-found'}`}>
                          Role: {n.role === 'owner' ? 'Owner' : 'Finder'}
                        </span>
                        <span className="pill pill-matched">{n.score}% Match</span>
                        {n.emailStatus === 'sent' && (
                          <span className="pill pill-resolved">Email Sent</span>
                        )}
                      </div>
                      <h4 style={{ fontSize: '0.98rem', fontWeight: 700, marginBottom: 4 }}>{n.title}</h4>
                      <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>{n.body}</p>
                      <div style={{ fontSize: '0.75rem', color: 'var(--muted)', marginTop: 6 }}>
                        {new Date(n.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleOpenNotif(n)}
                      style={{ flexShrink: 0 }}
                    >
                      Open Case
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      <footer className="footer">
        VIT Find • Private Campus Lost &amp; Found Portal for VIT Pune Students • Anti-fake-claim AI matching (&gt;85% threshold)
      </footer>

      {selectedMatch && (
        <MatchDetailModal
          match={selectedMatch}
          currentUser={user}
          onClose={() => {
            setSelectedMatchId(null);
            if (window.location.hash.startsWith('#match-')) {
              window.history.replaceState(null, '', window.location.pathname);
            }
          }}
        />
      )}

      {toast && (
        <div
          className={`floating-popup popup-${toast.type || 'info'}`}
          role="alert"
          aria-live="assertive"
        >
          <div className="floating-popup-icon">
            {toast.target === 'chat' ? <MessageSquare size={18} /> : <BellRing size={18} />}
          </div>
          <div className="floating-popup-body">
            <div className="floating-popup-title">
              {toast.target === 'chat'
                ? 'New Private Message'
                : toast.target === 'match'
                  ? 'New >85% Match'
                  : 'VIT Find Alert'}
            </div>
            <div className="floating-popup-text">{toast.message}</div>
            {toast.matchId && (
              <div className="floating-popup-actions">
                <button
                  type="button"
                  className="floating-popup-open"
                  onClick={() => {
                    if (toast.target === 'match') {
                      setSelectedMatchId(toast.matchId);
                      setActiveTab('dashboard');
                    } else {
                      setActiveChatMatchId(toast.matchId);
                      setActiveTab('messages');
                      handleActiveChatChange(toast.matchId);
                    }
                    setToast(null);
                  }}
                >
                  Open {toast.target === 'match' ? 'Match' : 'Chat'}
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            className="floating-popup-close"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
          >
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
