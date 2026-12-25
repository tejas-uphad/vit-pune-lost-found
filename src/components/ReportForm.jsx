import React, { useRef, useState } from 'react';
import {
  Search,
  PackageCheck,
  Lock,
  Sparkles,
  AlertCircle,
  CheckCircle2,
  Camera,
  Trash2,
} from 'lucide-react';
import { CATEGORIES, CAMPUS_LOCATIONS } from '../../lib/validation.js';
import { submitReport } from '../api.js';
import { compressPhotoFile, formatByteSize } from '../imageUtils.js';

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export default function ReportForm({ type, onSubmitted }) {
  const isLost = type === 'lost';
  const fileInputRef = useRef(null);
  const [form, setForm] = useState({
    category: CATEGORIES[0],
    title: '',
    brand: '',
    color: '',
    campusLocation: CAMPUS_LOCATIONS[0],
    locationDetail: '',
    eventDate: todayIso(),
    approxTime: '',
    description: '',
    uniqueMark: '',
    photoDataUrl: '',
  });
  const [photoProcessing, setPhotoProcessing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const update = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (error) setError('');
  };

  async function handlePhotoChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setPhotoProcessing(true);
    try {
      const compressed = await compressPhotoFile(file);
      update('photoDataUrl', compressed);
    } catch (err) {
      setError(err.message || 'Could not attach photo.');
      if (fileInputRef.current) fileInputRef.current.value = '';
    } finally {
      setPhotoProcessing(false);
    }
  }

  function handleRemovePhoto() {
    update('photoDataUrl', '');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setResult(null);
    setSubmitting(true);
    try {
      const res = await submitReport({ type, ...form });
      setResult(res);
      setForm({
        category: CATEGORIES[0],
        title: '',
        brand: '',
        color: '',
        campusLocation: CAMPUS_LOCATIONS[0],
        locationDetail: '',
        eventDate: todayIso(),
        approxTime: '',
        description: '',
        uniqueMark: '',
        photoDataUrl: '',
      });
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (onSubmitted) onSubmitted(res);
    } catch (err) {
      setError(err.message || 'Unable to submit report.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="form-card">
      <div className="form-header">
        <div
          className="form-header-icon"
          style={{
            background: isLost ? 'var(--amber-soft)' : 'var(--emerald-soft)',
            color: isLost ? 'var(--amber)' : 'var(--emerald)',
          }}
        >
          {isLost ? <Search size={22} /> : <PackageCheck size={22} />}
        </div>
        <div>
          <h2>{isLost ? 'Report a Lost Item' : 'Report a Found Item'}</h2>
          <p>
            {isLost
              ? 'Submitted privately. Only you can see this report unless AI finds a matching found report above 85%.'
              : 'Thank you for helping a classmate! Your report stays hidden until the real owner is matched above 85%.'}
          </p>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>{error}</div>
        </div>
      )}

      {result && (
        <div className="alert alert-success" role="status">
          <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            {result.matchesFound > 0 ? (
              <>
                <strong>Report saved — {result.matchesFound} high-confidence match{result.matchesFound > 1 ? 'es' : ''} (&gt;85%) found!</strong>
                <div style={{ marginTop: 4 }}>
                  Both you and the matched VIT Pune student have been alerted according to your roles.
                  {!result.emailConfigured && ' (Email delivery is ready once your sender App Password is configured; the private match alert is live in your dashboard now.)'}
                </div>
              </>
            ) : (
              <>
                <strong>Private report submitted securely.</strong>
                <div style={{ marginTop: 4 }}>
                  No existing opposite report scored above 85% yet. We will automatically compare every future report and alert both of you if a match crosses 85%.
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <div className="form-grid">
          <div className="field">
            <label htmlFor={`${type}-category`}>Category *</label>
            <select
              id={`${type}-category`}
              value={form.category}
              onChange={(e) => update('category', e.target.value)}
              required
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor={`${type}-color`}>Primary Color *</label>
            <input
              id={`${type}-color`}
              type="text"
              placeholder="e.g., Matte Black, Navy Blue, Silver"
              value={form.color}
              onChange={(e) => update('color', e.target.value)}
              maxLength={40}
              required
            />
          </div>

          <div className="field full">
            <label htmlFor={`${type}-title`}>Item Title *</label>
            <input
              id={`${type}-title`}
              type="text"
              placeholder={
                isLost
                  ? 'e.g., boAt Airdopes 141 charging case'
                  : 'e.g., Black wireless earbuds case'
              }
              value={form.title}
              onChange={(e) => update('title', e.target.value)}
              minLength={3}
              maxLength={100}
              required
            />
          </div>

          <div className="field">
            <label htmlFor={`${type}-brand`}>Brand / Model (Recommended)</label>
            <input
              id={`${type}-brand`}
              type="text"
              placeholder="e.g., boAt, Casio fx-991EX, Apple, HP"
              value={form.brand}
              onChange={(e) => update('brand', e.target.value)}
              maxLength={60}
            />
          </div>

          <div className="field">
            <label htmlFor={`${type}-date`}>{isLost ? 'Date Lost *' : 'Date Found *'}</label>
            <input
              id={`${type}-date`}
              type="date"
              value={form.eventDate}
              onChange={(e) => update('eventDate', e.target.value)}
              required
            />
          </div>

          <div className="field">
            <label htmlFor={`${type}-location`}>VIT Pune Campus Area *</label>
            <select
              id={`${type}-location`}
              value={form.campusLocation}
              onChange={(e) => update('campusLocation', e.target.value)}
              required
            >
              {CAMPUS_LOCATIONS.map((loc) => (
                <option key={loc} value={loc}>{loc}</option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor={`${type}-detail`}>Exact Spot / Room / Floor</label>
            <input
              id={`${type}-detail`}
              type="text"
              placeholder="e.g., 2nd floor reading table near window"
              value={form.locationDetail}
              onChange={(e) => update('locationDetail', e.target.value)}
              maxLength={160}
            />
          </div>

          <div className="field">
            <label htmlFor={`${type}-time`}>Approximate Time</label>
            <input
              id={`${type}-time`}
              type="text"
              placeholder="e.g., Around 2:30 PM"
              value={form.approxTime}
              onChange={(e) => update('approxTime', e.target.value)}
              maxLength={40}
            />
          </div>

          <div className="field full">
            <label htmlFor={`${type}-desc`}>Detailed Description *</label>
            <textarea
              id={`${type}-desc`}
              rows={3}
              placeholder={
                isLost
                  ? 'Describe size, case/cover, visible features, condition, etc.'
                  : 'Describe what you found accurately so the AI matcher can verify it.'
              }
              value={form.description}
              onChange={(e) => update('description', e.target.value)}
              minLength={10}
              maxLength={1200}
              required
            />
            <span className="field-hint">
              More accurate details help prevent false matches and keep the AI score trustworthy.
            </span>
          </div>

          <div className="field full secret-field-box">
            <label htmlFor={`${type}-secret`}>
              <Lock size={15} /> Private Identifying Mark / Secret Detail *
            </label>
            <textarea
              id={`${type}-secret`}
              rows={2}
              placeholder={
                isLost
                  ? 'e.g., Small scratch on bottom-left corner, yellow VIT club sticker, initials "TK" inside flap'
                  : 'e.g., Sticker, engraving, cracked corner, keychain charm, or specific visible mark'
              }
              value={form.uniqueMark}
              onChange={(e) => update('uniqueMark', e.target.value)}
              minLength={4}
              maxLength={400}
              required
            />
            <span className="field-hint" style={{ color: '#1e3a8a' }}>
              Anti-fake-claim shield: this detail is never shown to the other student in the match summary—only the AI matcher compares it privately.
            </span>
          </div>

          <div className="field full">
            <label htmlFor={`${type}-photo`}>
              <Camera size={15} style={{ verticalAlign: '-2px', marginRight: 5 }} />
              Item Photo (Optional)
            </label>

            {form.photoDataUrl ? (
              <div className="photo-preview-card">
                <img
                  src={form.photoDataUrl}
                  alt="Preview of attached item"
                  className="photo-preview-img"
                />
                <div className="photo-preview-info">
                  <strong>Photo attached</strong>
                  <span>{formatByteSize(form.photoDataUrl)} • Shared only if matched (&gt;85%)</span>
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    onClick={handleRemovePhoto}
                    style={{ marginTop: 8, width: 'fit-content' }}
                  >
                    <Trash2 size={13} /> Remove Photo
                  </button>
                </div>
              </div>
            ) : (
              <label className="photo-dropzone" htmlFor={`${type}-photo`}>
                <Camera size={22} color="#1e3a8a" />
                <strong>
                  {photoProcessing ? 'Compressing photo…' : 'Click to attach an optional photo'}
                </strong>
                <span>
                  JPG, PNG, or WebP • Automatically resized for fast upload. Only you—and your matched partner if AI matches above 85%—can see it.
                </span>
              </label>
            )}
            <input
              ref={fileInputRef}
              id={`${type}-photo`}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handlePhotoChange}
              disabled={photoProcessing || submitting}
              style={{ display: 'none' }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginTop: 22 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', color: 'var(--muted)' }}>
            <Sparkles size={15} color="#1e3a8a" /> Instant AI match check runs on submit (&gt;85% threshold)
          </div>
          <button
            type="submit"
            disabled={submitting || photoProcessing}
            className={`btn ${isLost ? 'btn-amber' : 'btn-emerald'}`}
          >
            {submitting ? (
              <>
                <span className="spinner-sm" /> Saving &amp; scanning matches…
              </>
            ) : (
              isLost ? 'Submit Private Lost Report' : 'Submit Private Found Report'
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
