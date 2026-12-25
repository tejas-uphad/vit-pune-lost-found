// Role-based Gmail SMTP email sender (Nodemailer + 16-digit App Password)
// Gracefully degrades to logged preview when credentials are not yet configured.

import nodemailer from 'nodemailer';

let cachedTransporter = null;
let cachedUser = null;

function getMailConfig() {
  const user = (process.env.GMAIL_USER || '').trim();
  const pass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '').trim();
  return { user, pass, configured: Boolean(user && pass) };
}

function getTransporter() {
  const { user, pass, configured } = getMailConfig();
  if (!configured) return null;
  if (!cachedTransporter || cachedUser !== user) {
    cachedTransporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user, pass },
    });
    cachedUser = user;
  }
  return { transporter: cachedTransporter, user };
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function isEmailConfigured() {
  return getMailConfig().configured;
}

function buildRoleEmail({ role, match, appUrl }) {
  const safeUrl = appUrl ? `${appUrl.replace(/\/+$/, '')}/#match-${match.id}` : '';
  const score = match.score;

  if (role === 'owner') {
    const subject = `[VIT Find] ${score}% Match Found for Your Lost ${match.lostSummary.title}`;
    const text = [
      `Hello ${match.lostOwnerName},`,
      ``,
      `Great news! Our AI matching engine found a high-confidence match (${score}%) for your lost item report:`,
      `• Your Lost Item: ${match.lostSummary.title} (${match.lostSummary.category})`,
      `• Found Near: ${match.foundSummary.campusLocation}`,
      `• Match Date: ${match.foundSummary.eventDate}`,
      ``,
      `YOUR ROLE: Owner of the Lost Item`,
      `PAIRED FINDER (verified VIT Pune email): ${match.finderName} <${match.finderEmail}>`,
      ``,
      `ANTI-FAKE-CLAIM PRIVACY: Only you and the finder can view this match. Nobody else on campus can see your item report.`,
      `Next step: Contact the finder via the private match page or their verified @vit.edu email, describe your private identifying mark to confirm ownership, and arrange a safe handoff in a public campus spot (like the Bibwewadi Central Library or Main Gate Security Desk).`,
      safeUrl ? `Open private match: ${safeUrl}` : '',
      ``,
      `— VIT Find (VIT Pune Campus Lost & Found)`,
    ]
      .filter(Boolean)
      .join('\n');

    const html = `
      <div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;background:#f8fafc;padding:24px;border-radius:12px;border:1px solid #e2e8f0;color:#0f172a;">
        <div style="background:#0f172a;color:#ffffff;padding:18px 22px;border-radius:10px;margin-bottom:20px;">
          <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#93c5fd;font-weight:700;">VIT Pune Lost &amp; Found</div>
          <h1 style="margin:6px 0 0;font-size:20px;font-weight:700;">${score}% Match Found for Your Lost Item</h1>
        </div>
        <p style="font-size:15px;line-height:1.6;margin:0 0 14px;">Hello <strong>${escapeHtml(match.lostOwnerName)}</strong>,</p>
        <p style="font-size:15px;line-height:1.6;margin:0 0 16px;">Your lost item report matched a found item report submitted by a verified VIT Pune student with <strong>${score}% confidence</strong> (above the strict 85% threshold).</p>
        <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:16px;margin-bottom:16px;">
          <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#059669;font-weight:700;margin-bottom:8px;">Your Role: Lost Item Owner</div>
          <p style="margin:4px 0;font-size:14px;"><strong>Your Item:</strong> ${escapeHtml(match.lostSummary.title)} (${escapeHtml(match.lostSummary.category)})</p>
          <p style="margin:4px 0;font-size:14px;"><strong>Found Location:</strong> ${escapeHtml(match.foundSummary.campusLocation)}</p>
          <p style="margin:4px 0;font-size:14px;"><strong>Date Found:</strong> ${escapeHtml(match.foundSummary.eventDate)}</p>
          <p style="margin:10px 0 0;font-size:14px;padding-top:10px;border-top:1px solid #e2e8f0;"><strong>Matched Finder:</strong> ${escapeHtml(match.finderName)} (<a href="mailto:${escapeHtml(match.finderEmail)}" style="color:#1d4ed8;">${escapeHtml(match.finderEmail)}</a>)</p>
        </div>
        <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:14px 16px;font-size:13px;line-height:1.5;color:#1e3a8a;margin-bottom:18px;">
          <strong>Anti-Fake-Claim Safety:</strong> Only you and ${escapeHtml(match.finderName)} can view this match. Meet at a public campus spot (Library Desk or Main Gate Security) and confirm your private identifying detail before receiving the item.
        </div>
        ${safeUrl ? `<a href="${escapeHtml(safeUrl)}" style="display:inline-block;background:#1e3a8a;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;font-size:14px;">Open Private Match Page</a>` : ''}
        <p style="font-size:12px;color:#64748b;margin:20px 0 0;">VIT Find • Private Campus Lost &amp; Found Portal</p>
      </div>`;

    return { to: match.lostOwnerEmail, subject, text, html };
  }

  // Role: finder
  const subject = `[VIT Find] Verified Owner Matched (${score}%) for Found ${match.foundSummary.title}`;
  const text = [
    `Hello ${match.finderName},`,
    ``,
    `Thank you for helping a fellow VIT Pune student! Our AI matching engine matched the item you found with a lost item report (${score}% confidence):`,
    `• Item You Found: ${match.foundSummary.title} (${match.foundSummary.category})`,
    `• Lost Near: ${match.lostSummary.campusLocation}`,
    `• Date Lost: ${match.lostSummary.eventDate}`,
    ``,
    `YOUR ROLE: Finder`,
    `MATCHED OWNER (verified VIT Pune email): ${match.lostOwnerName} <${match.lostOwnerEmail}>`,
    ``,
    `ANTI-FAKE-CLAIM SAFETY: Only you and the matched owner can see this case. Before handing over the item, ask the owner to confirm the private identifying mark in person at a public campus spot (e.g., Central Library or Main Gate Security Desk).`,
    safeUrl ? `Open private match: ${safeUrl}` : '',
    ``,
    `— VIT Find (VIT Pune Campus Lost & Found)`,
  ]
    .filter(Boolean)
    .join('\n');

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;background:#f8fafc;padding:24px;border-radius:12px;border:1px solid #e2e8f0;color:#0f172a;">
      <div style="background:#064e3b;color:#ffffff;padding:18px 22px;border-radius:10px;margin-bottom:20px;">
        <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#6ee7b7;font-weight:700;">VIT Pune Lost &amp; Found</div>
        <h1 style="margin:6px 0 0;font-size:20px;font-weight:700;">Owner Matched (${score}%) for the Item You Found</h1>
      </div>
      <p style="font-size:15px;line-height:1.6;margin:0 0 14px;">Hello <strong>${escapeHtml(match.finderName)}</strong>,</p>
      <p style="font-size:15px;line-height:1.6;margin:0 0 16px;">Thank you for reporting a found item on campus! A verified VIT Pune student's lost item report matched yours with <strong>${score}% confidence</strong> (above the strict 85% threshold).</p>
      <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:16px;margin-bottom:16px;">
        <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#1d4ed8;font-weight:700;margin-bottom:8px;">Your Role: Item Finder</div>
        <p style="margin:4px 0;font-size:14px;"><strong>Item You Found:</strong> ${escapeHtml(match.foundSummary.title)} (${escapeHtml(match.foundSummary.category)})</p>
        <p style="margin:4px 0;font-size:14px;"><strong>Owner Reported Lost Near:</strong> ${escapeHtml(match.lostSummary.campusLocation)}</p>
        <p style="margin:4px 0;font-size:14px;"><strong>Date Lost:</strong> ${escapeHtml(match.lostSummary.eventDate)}</p>
        <p style="margin:10px 0 0;font-size:14px;padding-top:10px;border-top:1px solid #e2e8f0;"><strong>Matched Owner:</strong> ${escapeHtml(match.lostOwnerName)} (<a href="mailto:${escapeHtml(match.lostOwnerEmail)}" style="color:#1d4ed8;">${escapeHtml(match.lostOwnerEmail)}</a>)</p>
      </div>
      <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;padding:14px 16px;font-size:13px;line-height:1.5;color:#065f46;margin-bottom:18px;">
        <strong>Verification Tip:</strong> Only you and ${escapeHtml(match.lostOwnerName)} can view this match. Please verify the secret identifying detail in person before returning the item, and meet in a busy campus area.
      </div>
      ${safeUrl ? `<a href="${escapeHtml(safeUrl)}" style="display:inline-block;background:#065f46;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;font-size:14px;">Open Private Match Page</a>` : ''}
      <p style="font-size:12px;color:#64748b;margin:20px 0 0;">VIT Find • Private Campus Lost &amp; Found Portal</p>
    </div>`;

  return { to: match.finderEmail, subject, text, html };
}

export async function sendMatchEmails(match, appUrl) {
  const ownerMail = buildRoleEmail({ role: 'owner', match, appUrl });
  const finderMail = buildRoleEmail({ role: 'finder', match, appUrl });

  const transportInfo = getTransporter();
  if (!transportInfo) {
    console.log(
      `[MAILER - SMTP NOT CONFIGURED] Would send role-based match emails for match ${match.id} (${match.score}%): ` +
        `Owner -> ${ownerMail.to} | Finder -> ${finderMail.to}`
    );
    return {
      owner: 'logged_unconfigured',
      finder: 'logged_unconfigured',
      sentAt: new Date().toISOString(),
      note: 'SMTP credentials not yet configured; private in-portal match notifications were delivered.',
    };
  }

  const { transporter, user } = transportInfo;
  const fromAddress = `"VIT Find — VIT Pune" <${user}>`;
  const result = { owner: 'failed', finder: 'failed', sentAt: new Date().toISOString(), note: '' };

  try {
    await transporter.sendMail({ from: fromAddress, ...ownerMail });
    result.owner = 'sent';
  } catch (err) {
    console.error('Failed to send owner match email:', err.message);
    result.owner = 'failed';
    result.note = `Owner email error: ${err.message}`;
  }

  try {
    await transporter.sendMail({ from: fromAddress, ...finderMail });
    result.finder = 'sent';
  } catch (err) {
    console.error('Failed to send finder match email:', err.message);
    result.finder = 'failed';
    result.note = [result.note, `Finder email error: ${err.message}`].filter(Boolean).join(' | ');
  }

  return result;
}
