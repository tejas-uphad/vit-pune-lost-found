import React, { useState } from 'react';
import {
  ShieldCheck,
  Lock,
  Sparkles,
  MailCheck,
  ExternalLink,
  AlertCircle,
  CheckCircle2,
  EyeOff,
} from 'lucide-react';

export default function LoginView({ onSignIn, signingIn, errorMessage, showOpenExternal }) {
  const [standaloneUrl] = useState(() => {
    try {
      const u = new URL(window.location.href);
      if (u.hostname === '127.0.0.1') u.hostname = 'localhost';
      return u.toString();
    } catch {
      return window.location.href;
    }
  });

  return (
    <div className="login-shell">
      <section className="login-hero">
        <div className="brand-mark">
          <div className="brand-icon" style={{ background: 'rgba(255,255,255,0.14)', boxShadow: 'none' }}>
            <ShieldCheck size={22} />
          </div>
          <div>
            <div className="brand-name" style={{ color: '#fff' }}>VIT Find</div>
            <div className="brand-sub" style={{ color: '#93c5fd' }}>VIT Pune • Private Lost &amp; Found</div>
          </div>
        </div>

        <div className="login-hero-content" style={{ marginTop: '48px' }}>
          <div className="hero-kicker">
            <Lock size={14} /> Zero Public Listings • Anti-Fake-Claim Design
          </div>
          <h1>Lost something on campus? Recover it privately.</h1>
          <p className="hero-lead">
            Unlike public lost-and-found boards where anyone can claim your belongings, VIT Find keeps every report completely private. Only when AI verifies a match strictly above <strong>85%</strong> are the Owner and Finder connected.
          </p>

          <div className="step-list">
            <div className="step-card">
              <div className="step-num">1</div>
              <div>
                <h3>Submit a private report</h3>
                <p>Describe your lost or found item plus a secret identifying mark. No other student can browse or see it.</p>
              </div>
            </div>
            <div className="step-card">
              <div className="step-num">2</div>
              <div>
                <h3>AI matches strictly above 85%</h3>
                <p>Reports are compared across category, brand, color, hidden marks, campus spot, and timeline to block fake claims.</p>
              </div>
            </div>
            <div className="step-card">
              <div className="step-num">3</div>
              <div>
                <h3>Private role-based email alerts</h3>
                <p>Both students receive tailored emails according to their role (Owner or Finder) and connect in a private case chat.</p>
              </div>
            </div>
          </div>
        </div>

        <div className="hero-footer">
          <span><EyeOff size={15} /> No public feed</span>
          <span><Sparkles size={15} /> &gt;85% AI confidence gate</span>
          <span><MailCheck size={15} /> Verified @vit.edu students only</span>
        </div>
      </section>

      <section className="login-panel">
        <div className="login-card">
          <h2>Student Sign In</h2>
          <p>Sign in with your verified VIT Pune Google account to submit private reports or check your matches.</p>

          <div className="email-rule-box">
            <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              Only official college emails matching <code>firstname.prn@vit.edu</code> are accepted. Personal Gmail or external accounts are blocked automatically.
            </div>
          </div>

          {errorMessage && (
            <div className="alert alert-error" role="alert">
              <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <div>{errorMessage}</div>
                {showOpenExternal && (
                  <a
                    href={standaloneUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="standalone-link"
                  >
                    Open in Browser to Sign In <ExternalLink size={14} />
                  </a>
                )}
              </div>
            </div>
          )}

          <button
            type="button"
            className="google-btn"
            onClick={onSignIn}
            disabled={signingIn}
          >
            {signingIn ? (
              <>
                <span className="spinner-sm" style={{ borderColor: 'rgba(30,58,138,0.2)', borderTopColor: '#1e3a8a' }} />
                Verifying college account…
              </>
            ) : (
              <>
                <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3c-1.6 4.7-6.1 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
                  <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
                  <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2c-2 1.5-4.6 2.4-7.2 2.4-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
                  <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.1-4.1 5.6l6.2 5.2C41.1 35.4 44 30.2 44 24c0-1.3-.1-2.4-.4-3.5z" />
                </svg>
                Sign in with Google
              </>
            )}
          </button>

          {showOpenExternal && !errorMessage && (
            <div style={{ textAlign: 'center' }}>
              <a
                href={standaloneUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="standalone-link"
              >
                Open in Browser to Sign In <ExternalLink size={14} />
              </a>
            </div>
          )}

          <div className="privacy-guarantees">
            <div className="guarantee-row">
              <CheckCircle2 size={16} />
              <span>Your reports stay 100% invisible to other students</span>
            </div>
            <div className="guarantee-row">
              <CheckCircle2 size={16} />
              <span>Secret identifying details stay hidden even after matching</span>
            </div>
            <div className="guarantee-row">
              <CheckCircle2 size={16} />
              <span>No password needed — uses your campus Google login</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
