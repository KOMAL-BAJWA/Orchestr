// ─── Routing: /api/admin/* → Node port 5000 (PostgreSQL)
//              everything else → Python port 8000 (SQLite + AI)
const NODE_URL = 'http://localhost:5000';
const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';

async function request(path, options = {}) {
  const url = path.startsWith('/api/') ? `${NODE_URL}${path}` : `${BASE_URL}${path}`;
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || err.message || `API error ${res.status}`);
  }
  return res.json();
}

// ─── Participants (Node → PostgreSQL) ────────────────────────────────────────
export const participantsApi = {
  getAll: (eventId = 1) => request('/api/admin/participants'),
  getById: (id) => request(`/api/admin/participants/${id}`),
  getByEmail: (email, eventId = 1) => request(`/participants/by-email/${encodeURIComponent(email)}?event_id=${eventId}`),
  add: (data) => request('/api/admin/participants', { method: 'POST', body: JSON.stringify(data) }),
  updateStage: (id, stage) => request(`/participants/${id}/stage`, { method: 'PUT', body: JSON.stringify({ stage }) }),
  delete: (id) => request(`/api/admin/participants/${id}`, { method: 'DELETE' }),
};

// ─── Teams — Node backend (PostgreSQL, Person 3's algorithm) ─────────────────
export const adminTeamsApi = {
  getAll: (status = 'DRAFT') => request(`/api/admin/teams?status=${encodeURIComponent(status)}`),
  generate: (retryLimit = 80) => request('/api/admin/generate-teams', {
    method: 'POST',
    body: JSON.stringify({ retryLimit }),
  }),
  approveAndPublish: () => request('/api/admin/approve-publish-teams', {
    method: 'POST',
    body: JSON.stringify({}),
  }),
};

// ─── Teams — Python backend (SQLite, scores + AI rationale) ──────────────────
export const teamsApi = {
  getAll: (eventId = 1) => request(`/teams?event_id=${eventId}`),
  create: (data) => request('/teams', { method: 'POST', body: JSON.stringify(data) }),
  delete: (teamId) => request(`/teams/${teamId}`, { method: 'DELETE' }),
  generate: (eventId = 1) => request('/generate-teams', { method: 'POST', body: JSON.stringify({ event_id: eventId }) }),
  approve: (eventId = 1) => request('/approve-teams', { method: 'POST', body: JSON.stringify({ event_id: eventId }) }),
  getPendingCount: (eventId = 1) => request(`/teams/pending-approval?event_id=${eventId}`),
};

// ─── Scores (Python → SQLite) ─────────────────────────────────────────────────
export const scoresApi = {
  submit: (data) => request('/scores', { method: 'POST', body: JSON.stringify(data) }),
  getByTeam: (teamId) => request(`/scores/${teamId}`),
};

// ─── Activity Log ─────────────────────────────────────────────────────────────
export const activityApi = {
  getLog: (eventId = 1) => request(`/activity-log?event_id=${eventId}`),
};

// ─── Event Stages ─────────────────────────────────────────────────────────────
export const stageApi = {
  getStages: (eventId = 1) => request(`/event-stages?event_id=${eventId}`),
  advanceStage: (fromStage, toStage, eventId = 1, teamId = null) =>
    request('/advance-stage', {
      method: 'POST',
      body: JSON.stringify({ from_stage: fromStage, to_stage: toStage, event_id: eventId, team_id: teamId }),
    }),
};

// ─── Events ───────────────────────────────────────────────────────────────────
export const eventsApi = {
  getAll: (organizerId) => request(`/events?organizer_id=${organizerId}`),
  create: (data) => request('/events', { method: 'POST', body: JSON.stringify(data) }),
  update: (eventId, data) => request(`/events/${eventId}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (eventId) => request(`/events/${eventId}`, { method: 'DELETE' }),
};

// ─── AI ───────────────────────────────────────────────────────────────────────
export const aiApi = {
  generateRationale: (data) => request('/generate-rationale', { method: 'POST', body: JSON.stringify(data) }),
  draftEmail: (data) => request('/draft-email', { method: 'POST', body: JSON.stringify(data) }),
  generateRubric: (data) => request('/generate-rubric', { method: 'POST', body: JSON.stringify(data) }),
  explainAnomaly: (data) => request('/explain-anomaly', { method: 'POST', body: JSON.stringify(data) }),
  compatibilitySummary: (data) => request('/compatibility-summary', { method: 'POST', body: JSON.stringify(data) }),
  configureEvent: (data) => request('/configure-event', { method: 'POST', body: JSON.stringify(data) }),
};

// ─── useApi hook ──────────────────────────────────────────────────────────────
import { useState, useEffect, useCallback } from 'react';

export function useApi(apiFn, ...args) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiFn(...args);
      setData(result);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(args)]);

  useEffect(() => { fetchData(); }, [fetchData]);
  return { data, loading, error, refetch: fetchData };
}