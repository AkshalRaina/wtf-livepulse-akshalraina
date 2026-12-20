// REST client. Paths are relative: Vite (dev) and nginx (Docker) proxy /api to the backend.

// Fetches JSON; throws an Error with the server's message on failure.
async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
  } catch {
    throw new Error('Cannot reach the server');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

const post = (path, data) => request(path, { method: 'POST', body: JSON.stringify(data || {}) });

export const api = {
  gyms: () => request('/gyms'),
  live: (gymId) => request(`/gyms/${gymId}/live`),
  analytics: (gymId, range) => request(`/gyms/${gymId}/analytics?dateRange=${range}`),
  crossGym: () => request('/analytics/cross-gym'),
  activity: () => request('/analytics/activity'),
  anomalies: () => request('/anomalies?status=recent'),
  dismiss: (id) => request(`/anomalies/${id}/dismiss`, { method: 'PATCH' }),
  simStatus: () => request('/simulator/status'),
  simStart: (speed) => post('/simulator/start', { speed }),
  simStop: () => post('/simulator/stop'),
  simReset: () => post('/simulator/reset'),
};
