import React, { useState, useEffect } from 'react';
import {
  MessageSquare,
  Lock,
  Mail,
  ExternalLink,
  ArrowLeft,
  Sparkles,
  Copy,
  Check,
  BellRing,
} from 'lucide-react';
import PrivateChatBox from './PrivateChatBox.jsx';

export default function MessagesView({
  matches,
  currentUser,
  onOpenMatchDetails,
  initialMatchId = null,
  unreadCounts = {},
  onActiveMatchChange = null,
  deviceAlertPerm = 'default',
  onEnableDeviceAlerts = null,
  onTestDeviceAlert = null,
}) {
  const [activeMatchId, setActiveMatchId] = useState(
    initialMatchId || matches[0]?.id || null
  );
  const [mobileShowChat, setMobileShowChat] = useState(Boolean(initialMatchId));
  const [copiedEmail, setCopiedEmail] = useState(false);

  useEffect(() => {
    if (matches.length === 0) {
      setActiveMatchId(null);
      return;
    }
    if (!activeMatchId || !matches.some((m) => m.id === activeMatchId)) {
      setActiveMatchId(matches[0].id);
    }
  }, [matches, activeMatchId]);

  useEffect(() => {
    if (initialMatchId && matches.some((m) => m.id === initialMatchId)) {
      setActiveMatchId(initialMatchId);
      setMobileShowChat(true);
    }
  }, [initialMatchId, matches]);

  useEffect(() => {
    if (onActiveMatchChange && activeMatchId) {
      onActiveMatchChange(activeMatchId);
    }
  }, [activeMatchId, onActiveMatchChange]);

  if (matches.length === 0) {
    return (
      <div className="empty-state">
        <MessageSquare size={32} color="#94a3b8" />
        <h4>No private conversations unlocked yet</h4>
        <p>
          To protect students from spam and fake claims, the private chat box only unlocks after AI matches a Lost report and a Found report strictly above <strong>85%</strong>.
        </p>
      </div>
    );
  }

  const activeMatch = matches.find((m) => m.id === activeMatchId) || matches[0];
  const isOwner = activeMatch.lostOwnerId === currentUser.uid;
  const partnerName = isOwner ? activeMatch.finderName : activeMatch.lostOwnerName;
  const partnerEmail = isOwner ? activeMatch.finderEmail : activeMatch.lostOwnerEmail;
  const partnerRoleLabel = isOwner ? 'Finder' : 'Lost Item Owner';
  const itemTitle = isOwner
    ? activeMatch.lostSummary?.title
    : activeMatch.foundSummary?.title;

  function handleSelect(matchId) {
    setActiveMatchId(matchId);
    setMobileShowChat(true);
  }

  function handleCopyEmail() {
    navigator.clipboard?.writeText(partnerEmail);
    setCopiedEmail(true);
    setTimeout(() => setCopiedEmail(false), 1800);
  }

  return (
    <section className="section-block">
      <div className="section-header" style={{ flexWrap: 'wrap' }}>
        <h3>
          <MessageSquare size={18} color="#1e3a8a" /> Private Messages
        </h3>
        <span className="pill pill-private">
          <Lock size={11} /> End-to-end isolated to matched pairs
        </span>
      </div>

      {deviceAlertPerm !== 'unsupported' && deviceAlertPerm !== 'granted' && (
        <div className="device-alert-bar">
          <div className="device-alert-bar-left">
            <BellRing size={18} color="#1e3a8a" style={{ flexShrink: 0 }} />
            <div>
              <strong>Get WhatsApp-style pop-up alerts on your device</strong>
              <span>
                {deviceAlertPerm === 'denied'
                  ? 'Notifications are blocked in browser settings—allow them for this site to receive pop-ups when you get a message.'
                  : 'Get instant device notifications and a sound chime whenever your matched partner sends a message (even if this tab is minimized).'}
              </span>
            </div>
          </div>
          {deviceAlertPerm === 'default' && onEnableDeviceAlerts && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onEnableDeviceAlerts}>
              <BellRing size={14} /> Turn On Device Alerts
            </button>
          )}
        </div>
      )}

      {deviceAlertPerm === 'granted' && onTestDeviceAlert && (
        <div className="device-alert-bar device-alert-bar-on">
          <div className="device-alert-bar-left">
            <BellRing size={16} color="#059669" style={{ flexShrink: 0 }} />
            <span>
              <strong>Device pop-up alerts are ON</strong> — you&apos;ll be notified here and on your device while the browser stays open.
            </span>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={onTestDeviceAlert}>
            Send Test Pop-Up
          </button>
        </div>
      )}

      <div className={`messages-layout ${mobileShowChat ? 'mobile-chat-open' : ''}`}>
        {/* Left pane: Matched conversations */}
        <aside className="conv-list" aria-label="Matched conversations">
          <div className="conv-list-header">
            <span>Matched Cases ({matches.length})</span>
            <Sparkles size={14} color="#059669" />
          </div>
          <div className="conv-items">
            {matches.map((m) => {
              const ownerSide = m.lostOwnerId === currentUser.uid;
              const name = ownerSide ? m.finderName : m.lostOwnerName;
              const title = ownerSide ? m.lostSummary?.title : m.foundSummary?.title;
              const isSelected = m.id === activeMatch.id;
              const unread = unreadCounts[m.id] || 0;
              return (
                <button
                  key={m.id}
                  type="button"
                  className={`conv-item ${isSelected ? 'active' : ''}`}
                  onClick={() => handleSelect(m.id)}
                >
                  <div className="conv-item-top">
                    <span className="conv-item-title">{title}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      {unread > 0 && <span className="conv-unread-badge">{unread}</span>}
                      <span className="conv-score">{m.score}%</span>
                    </div>
                  </div>
                  <div className="conv-item-sub">
                    {ownerSide ? 'Finder' : 'Owner'}: {name}
                  </div>
                  <div className="conv-item-pills">
                    <span className={`pill ${ownerSide ? 'pill-lost' : 'pill-found'}`}>
                      You: {ownerSide ? 'Owner' : 'Finder'}
                    </span>
                    <span className={`pill ${m.status === 'resolved' ? 'pill-resolved' : 'pill-matched'}`}>
                      {m.status === 'resolved' ? 'Returned' : 'Active'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right pane: Live private chat room */}
        <div className="conv-chat-pane">
          <div className="conv-chat-topbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <button
                type="button"
                className="icon-btn mobile-back-btn"
                onClick={() => setMobileShowChat(false)}
                aria-label="Back to conversations"
              >
                <ArrowLeft size={16} />
              </button>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '0.98rem' }}>{itemTitle}</strong>
                  <span className="score-badge" style={{ padding: '2px 8px', fontSize: '0.76rem' }}>
                    {activeMatch.score}%
                  </span>
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span>{partnerRoleLabel}: <strong>{partnerName}</strong></span>
                  <span>•</span>
                  <span>{partnerEmail}</span>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button type="button" className="btn btn-outline btn-sm" onClick={handleCopyEmail}>
                {copiedEmail ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy Email</>}
              </button>
              <a
                href={`mailto:${partnerEmail}?subject=${encodeURIComponent(`VIT Find Match (${activeMatch.score}%): ${itemTitle || 'Campus Item'}`)}`}
                className="btn btn-emerald btn-sm"
                style={{ textDecoration: 'none' }}
              >
                <Mail size={13} /> Email
              </a>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => onOpenMatchDetails(activeMatch.id)}
              >
                <ExternalLink size={13} /> Case Details
              </button>
            </div>
          </div>

          <PrivateChatBox match={activeMatch} currentUser={currentUser} tall />
        </div>
      </div>
    </section>
  );
}
