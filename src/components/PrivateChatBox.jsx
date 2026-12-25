import React, { useEffect, useRef, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  ShieldCheck,
  Send,
  Lock,
  Sparkles,
  AlertCircle,
} from 'lucide-react';
import { db, handleFirestoreError } from '../firebase.js';
import { fetchMatchMessages, sendMatchMessage } from '../api.js';

const OWNER_QUICK_REPLIES = [
  'Hi! I can describe the secret identifying detail to confirm ownership.',
  'Can we meet at Bibwewadi Central Library Desk?',
  'Can we meet at the Main Gate Security Desk?',
  'Thank you so much for reporting this! When are you free on campus?',
];

const FINDER_QUICK_REPLIES = [
  'Hi! Before we meet, please confirm the private identifying detail.',
  'I am near Bibwewadi Central Library Desk if you want to pick it up.',
  'I can hand it over at the Main Gate Security Desk.',
  'Got it—that matches! What time works best for you on campus?',
];

function formatDateLabel(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function PrivateChatBox({ match, currentUser, tall = false, onMessageCount }) {
  const isOwner = match.lostOwnerId === currentUser.uid;
  const myRole = isOwner ? 'owner' : 'finder';
  const partnerName = isOwner ? match.finderName : match.lostOwnerName;
  const quickReplies = isOwner ? OWNER_QUICK_REPLIES : FINDER_QUICK_REPLIES;

  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msgText, setMsgText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef(null);
  const inputRef = useRef(null);

  const loadFromServer = async () => {
    try {
      const res = await fetchMatchMessages(match.id);
      if (Array.isArray(res.messages)) {
        setMessages(res.messages);
        setError('');
        if (onMessageCount) onMessageCount(match.id, res.messages.length);
      }
    } catch (err) {
      if (err?.message?.includes('dismissed')) {
        setError('This private chat is no longer accessible.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (match.status !== 'active' && match.status !== 'resolved') {
      setMessages([]);
      setLoading(false);
      setError('This private chat is no longer accessible.');
      return undefined;
    }
    setLoading(true);
    setError('');
    loadFromServer();

    const q = query(
      collection(db, 'matches', match.id, 'messages'),
      where('participantIds', 'array-contains', currentUser.uid)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
        setMessages(list);
        setLoading(false);
        if (onMessageCount) onMessageCount(match.id, list.length);
      },
      (err) => {
        handleFirestoreError(err, 'list', `matches/${match.id}/messages`);
        loadFromServer();
      }
    );
    return () => unsub();
  }, [match.id, currentUser.uid, onMessageCount]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  async function handleSend(e) {
    e?.preventDefault();
    const text = msgText.trim();
    if (!text || sending) return;
    setSending(true);
    setError('');
    try {
      const res = await sendMatchMessage(match.id, text);
      if (res.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === res.message.id)
            ? prev
            : [...prev, res.message]
        );
      }
      setMsgText('');
      inputRef.current?.focus();
    } catch (err) {
      setError(err.message || 'Could not send message.');
    } finally {
      setSending(false);
    }
  }

  function applyQuickReply(text) {
    setMsgText(text);
    inputRef.current?.focus();
  }

  let lastDateLabel = '';

  return (
    <div className={`chat-box ${tall ? 'chat-box-tall' : ''}`}>
      <div className="chat-header">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <ShieldCheck size={15} color="#059669" />
          Private Handoff Chat (only you &amp; {partnerName})
        </span>
        <span className="pill pill-private">
          <Lock size={11} /> Verified @vit.edu pair
        </span>
      </div>

      {error && (
        <div className="alert alert-error" style={{ margin: '10px 12px 0', borderRadius: 8 }} role="alert">
          <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>{error}</div>
        </div>
      )}

      <div className={`chat-messages ${tall ? 'chat-messages-tall' : ''}`}>
        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8, color: 'var(--muted)', padding: '28px 0', fontSize: '0.86rem' }}>
            <span className="spinner-sm" style={{ borderColor: 'rgba(30,58,138,0.2)', borderTopColor: '#1e3a8a' }} />
            Loading private messages…
          </div>
        ) : messages.length === 0 ? (
          <div className="chat-empty">
            <Sparkles size={22} color="#1e3a8a" />
            <strong>Start your private conversation</strong>
            <p>
              {myRole === 'finder'
                ? 'Ask the owner to confirm the hidden identifying detail before arranging a safe campus handoff.'
                : 'Share proof of your hidden identifying detail and suggest a public spot like Bibwewadi Central Library Desk.'}
            </p>
          </div>
        ) : (
          messages.map((m) => {
            const mine = m.senderId === currentUser.uid;
            const dateLabel = formatDateLabel(m.createdAt);
            const showDate = dateLabel && dateLabel !== lastDateLabel;
            lastDateLabel = dateLabel;
            return (
              <React.Fragment key={m.id}>
                {showDate && <div className="chat-date-divider">{dateLabel}</div>}
                <div className={`chat-bubble ${mine ? 'mine' : 'theirs'}`}>
                  <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.text}</div>
                  <div className="chat-meta">
                    {mine ? 'You' : `${m.senderName} (${m.senderRole === 'owner' ? 'Owner' : 'Finder'})`} •{' '}
                    {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
              </React.Fragment>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {match.status !== 'dismissed' && (
        <div className="chat-composer-wrap">
          {match.status === 'active' && (
            <div className="quick-replies" aria-label="Suggested quick replies">
              {quickReplies.map((reply) => (
                <button
                  key={reply}
                  type="button"
                  className="quick-reply-chip"
                  onClick={() => applyQuickReply(reply)}
                >
                  {reply}
                </button>
              ))}
            </div>
          )}

          <form className="chat-input-row" onSubmit={handleSend}>
            <input
              ref={inputRef}
              type="text"
              placeholder={
                myRole === 'finder'
                  ? 'Ask to verify the secret detail & suggest a campus pickup spot…'
                  : 'Confirm your secret detail & suggest a campus pickup spot…'
              }
              value={msgText}
              onChange={(e) => setMsgText(e.target.value)}
              maxLength={1000}
              disabled={sending}
            />
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={sending || !msgText.trim()}
            >
              {sending ? <span className="spinner-sm" /> : <Send size={14} />}
              {sending ? 'Sending…' : 'Send'}
            </button>
          </form>
          <div className="chat-hint-bar">
            <span>Meet safely at Library Desk or Main Gate Security</span>
            <span>{msgText.length}/1000</span>
          </div>
        </div>
      )}
    </div>
  );
}
