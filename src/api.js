import { auth } from './firebase';

async function authHeaders() {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first.');
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function apiRequest(url, options = {}) {
  const headers = await authHeaders();
  const res = await fetch(url, {
    ...options,
    headers: { ...headers, ...(options.headers || {}) },
  });
  let payload = {};
  try {
    payload = await res.json();
  } catch {
    payload = {};
  }
  if (!res.ok) {
    throw new Error(payload.error || `Request failed (${res.status})`);
  }
  return payload;
}

export async function syncStudentProfile() {
  return apiRequest('/api/auth/sync', { method: 'POST' });
}

export async function submitReport(data) {
  return apiRequest('/api/reports', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function scanReportMatches(reportId) {
  return apiRequest(`/api/reports/${encodeURIComponent(reportId)}/scan`, {
    method: 'POST',
  });
}

export async function deleteReport(reportId) {
  return apiRequest(`/api/reports/${encodeURIComponent(reportId)}`, {
    method: 'DELETE',
  });
}

export async function fetchMatches() {
  return apiRequest('/api/matches', { method: 'GET' });
}

export async function fetchMatchMessages(matchId) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/messages`, {
    method: 'GET',
  });
}

export async function sendMatchMessage(matchId, text) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/messages`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export async function resolveMatch(matchId) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/resolve`, {
    method: 'POST',
  });
}

export async function dismissMatch(matchId) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/dismiss`, {
    method: 'POST',
  });
}

export async function markNotificationRead(notifId) {
  return apiRequest(`/api/notifications/${encodeURIComponent(notifId)}/read`, {
    method: 'POST',
  });
}
