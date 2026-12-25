import React, { useState } from 'react';
import {
  X,
  Mail,
  Copy,
  Check,
  CheckCircle2,
  XCircle,
  Lock,
  Sparkles,
  MapPin,
  Calendar,
} from 'lucide-react';
import { resolveMatch, dismissMatch } from '../api.js';
import PrivateChatBox from './PrivateChatBox.jsx';

const BREAKDOWN_LABELS = {
  category: 'Category',
  color: 'Color',
  brand: 'Brand / Model',
  description: 'Description',
  uniqueDetail: 'Private Identifying Detail',
  location: 'Campus Zone',
  timeline: 'Date Timeline',
};

export default function MatchDetailModal({ match, currentUser, onClose }) {
  const isOwner = match.lostOwnerId === currentUser.uid;
  const partnerName = isOwner ? match.finderName : match.lostOwnerName;
  const partnerEmail = isOwner ? match.finderEmail : match.lostOwnerEmail;
  const partnerRoleLabel = isOwner ? 'Finder' : 'Lost Item Owner';

  const [copied, setCopied] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [lightboxSrc, setLightboxSrc] = useState(null);

  async function handleResolve() {
    setActionBusy(true);
    setActionError('');
    try {
      await resolveMatch(match.id);
    } catch (err) {
      setActionError(err.message || 'Could not update match status.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDismiss() {
    if (!window.confirm('Mark this match as NOT the same item? Both private reports will reopen for future AI matching.')) {
      return;
    }
    setActionBusy(true);
    setActionError('');
    try {
      await dismissMatch(match.id);
      onClose();
    } catch (err) {
      setActionError(err.message || 'Could not dismiss match.');
    } finally {
      setActionBusy(false);
    }
  }

  function handleCopyEmail() {
    navigator.clipboard?.writeText(partnerEmail);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const emailStatusRaw = isOwner ? match.emailStatus?.owner : match.emailStatus?.finder;
  const emailBadge =
    emailStatusRaw === 'sent'
      ? { label: 'Role-based email sent', cls: 'pill-resolved' }
      : emailStatusRaw === 'failed'
        ? { label: 'Email delivery failed (in-portal active)', cls: 'pill-lost' }
        : { label: 'In-portal alert active (SMTP pending setup)', cls: 'pill-matched' };

  const iConfirmed = isOwner ? match.ownerConfirmed : match.finderConfirmed;
  const partnerConfirmed = isOwner ? match.finderConfirmed : match.ownerConfirmed;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="score-badge">{match.score}% Match</div>
            <div>
              <h3 style={{ fontSize: '1.08rem', fontWeight: 800 }}>Private Case Details</h3>
              <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                Your role: <strong style={{ color: 'var(--ink)' }}>{isOwner ? 'Lost Item Owner' : 'Item Finder'}</strong> • Visible only to you and {partnerName}
              </div>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {actionError && (
            <div className="alert alert-error" role="alert">
              <div>{actionError}</div>
            </div>
          )}

          {/* Counterpart contact card */}
          <div className="contact-card">
            <div>
              <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--emerald-dark)' }}>
                Verified VIT Pune {partnerRoleLabel}
              </div>
              <div style={{ fontWeight: 800, fontSize: '1.05rem', marginTop: 2 }}>{partnerName}</div>
              <div style={{ fontSize: '0.88rem', color: 'var(--emerald-dark)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Mail size={14} /> {partnerEmail}
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="btn btn-outline btn-sm" onClick={handleCopyEmail}>
                {copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy Email</>}
              </button>
              <a
                href={`mailto:${partnerEmail}?subject=${encodeURIComponent(`VIT Find Match (${match.score}%): ${match.lostSummary?.title || 'Campus Item'}`)}`}
                className="btn btn-emerald btn-sm"
                style={{ textDecoration: 'none' }}
              >
                <Mail size={14} /> Email {partnerRoleLabel}
              </a>
            </div>
          </div>

          {/* Match reason & status */}
          <div className="alert alert-info" style={{ marginBottom: 0 }}>
            <Sparkles size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700, marginBottom: 2 }}>
                {match.matchEngine || 'AI Verification Engine'} — Exceeds 85% anti-fake-claim gate
              </div>
              <div>{match.matchReason}</div>
              <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <span className={`pill ${emailBadge.cls}`}>{emailBadge.label}</span>
                <span className="pill pill-private">
                  <Lock size={11} /> Secret marks stay hidden
                </span>
              </div>
            </div>
          </div>

          {/* Side-by-side summary */}
          <div className="compare-grid">
            <div className="compare-box">
              <span className="pill pill-lost">Lost Report {isOwner ? '(Yours)' : ''}</span>
              <h4>{match.lostSummary?.title}</h4>
              {match.lostSummary?.photoDataUrl && (
                <button
                  type="button"
                  className="compare-photo-btn"
                  onClick={() => setLightboxSrc(match.lostSummary.photoDataUrl)}
                  title="Click to enlarge photo"
                >
                  <img src={match.lostSummary.photoDataUrl} alt="Lost item photo" className="compare-photo" />
                  <span className="compare-photo-hint">Click to enlarge</span>
                </button>
              )}
              <p><strong>Category:</strong> {match.lostSummary?.category}</p>
              <p><strong>Brand / Color:</strong> {[match.lostSummary?.brand, match.lostSummary?.color].filter(Boolean).join(' • ')}</p>
              <p style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <MapPin size={13} /> {match.lostSummary?.campusLocation}
              </p>
              <p style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <Calendar size={13} /> {match.lostSummary?.eventDate} {match.lostSummary?.approxTime || ''}
              </p>
              <p style={{ marginTop: 6 }}>{match.lostSummary?.description}</p>
            </div>

            <div className="compare-box">
              <span className="pill pill-found">Found Report {!isOwner ? '(Yours)' : ''}</span>
              <h4>{match.foundSummary?.title}</h4>
              {match.foundSummary?.photoDataUrl && (
                <button
                  type="button"
                  className="compare-photo-btn"
                  onClick={() => setLightboxSrc(match.foundSummary.photoDataUrl)}
                  title="Click to enlarge photo"
                >
                  <img src={match.foundSummary.photoDataUrl} alt="Found item photo" className="compare-photo" />
                  <span className="compare-photo-hint">Click to enlarge</span>
                </button>
              )}
              <p><strong>Category:</strong> {match.foundSummary?.category}</p>
              <p><strong>Brand / Color:</strong> {[match.foundSummary?.brand, match.foundSummary?.color].filter(Boolean).join(' • ')}</p>
              <p style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <MapPin size={13} /> {match.foundSummary?.campusLocation}
              </p>
              <p style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <Calendar size={13} /> {match.foundSummary?.eventDate} {match.foundSummary?.approxTime || ''}
              </p>
              <p style={{ marginTop: 6 }}>{match.foundSummary?.description}</p>
            </div>
          </div>

          {/* AI Breakdown */}
          {match.breakdown && (
            <div>
              <h4 style={{ fontSize: '0.88rem', fontWeight: 700, marginBottom: 10 }}>
                AI Similarity Breakdown
              </h4>
              <div className="breakdown-grid">
                {Object.entries(BREAKDOWN_LABELS).map(([key, label]) => {
                  const val = Math.round(Number(match.breakdown[key] || 0));
                  return (
                    <div className="bar-row" key={key}>
                      <div className="bar-label">
                        <span>{label}</span>
                        <span>{val}%</span>
                      </div>
                      <div className="bar-track">
                        <div className="bar-fill" style={{ width: `${val}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Reusable private handoff chat box */}
          <PrivateChatBox match={match} currentUser={currentUser} />

          {/* Resolution controls */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <div style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
              {match.status === 'resolved' ? (
                <strong style={{ color: 'var(--emerald-dark)' }}>Case resolved — both students confirmed item return!</strong>
              ) : (
                <>
                  Return confirmation: You ({iConfirmed ? 'Confirmed' : 'Pending'}) • {partnerName} ({partnerConfirmed ? 'Confirmed' : 'Pending'})
                </>
              )}
            </div>
            {match.status === 'active' && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button type="button" className="btn btn-danger-outline btn-sm" onClick={handleDismiss} disabled={actionBusy}>
                  <XCircle size={14} /> Not My Item
                </button>
                {!iConfirmed && (
                  <button type="button" className="btn btn-emerald btn-sm" onClick={handleResolve} disabled={actionBusy}>
                    <CheckCircle2 size={14} /> Confirm Returned
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {lightboxSrc && (
        <div
          className="lightbox-overlay"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxSrc(null);
          }}
        >
          <button
            type="button"
            className="lightbox-close"
            onClick={() => setLightboxSrc(null)}
            aria-label="Close photo preview"
          >
            <X size={20} />
          </button>
          <img
            src={lightboxSrc}
            alt="Full size item confirmation"
            className="lightbox-img"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
