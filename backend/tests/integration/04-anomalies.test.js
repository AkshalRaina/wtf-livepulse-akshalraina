// /api/anomalies endpoints and the detection engine against the seeded data
// (spec §3.3, §6.1, §9.2). Tests run in order: the list starts empty, detection
// then finds the seeded scenarios, and finally an anomaly is auto-resolved.
const { api, pool, gymByName, MISSING_ID } = require('./helpers');
const { runDetection } = require('../../src/services/anomalyService');
const { startAnomalyDetector, stopAnomalyDetector } = require('../../src/jobs/anomalyDetector');

let bandra;
let saltLake;

beforeAll(async () => {
  await pool.query('DELETE FROM anomalies');
  bandra = await gymByName('Bandra');
  saltLake = await gymByName('Salt Lake');
});

afterAll(async () => {
  stopAnomalyDetector();
  await pool.end();
});

// The open anomaly of one type at one gym, from the API.
async function openAnomaly(gym, type) {
  const res = await api.get(`/api/anomalies?gym_id=${gym.id}`).expect(200);
  return res.body.find((a) => a.type === type);
}

describe('GET /api/anomalies', () => {
  test('returns an empty array when no anomalies exist', async () => {
    const res = await api.get('/api/anomalies').expect(200);
    expect(res.body).toEqual([]);
  });

  test('detection finds the seeded capacity breach (critical) and revenue drop (warning)', async () => {
    await runDetection();

    const breach = await openAnomaly(bandra, 'capacity_breach');
    const drop = await openAnomaly(saltLake, 'revenue_drop');
    expect(breach).toEqual(expect.objectContaining({ severity: 'critical', resolved: false, gym_name: bandra.name }));
    expect(drop).toEqual(expect.objectContaining({ severity: 'warning', resolved: false }));
  });

  test('running detection again does not create duplicates', async () => {
    await runDetection();
    const res = await api.get(`/api/anomalies?gym_id=${bandra.id}`).expect(200);
    expect(res.body.filter((a) => a.type === 'capacity_breach')).toHaveLength(1);
  });

  test('filters by severity and lists newest first', async () => {
    const res = await api.get('/api/anomalies?severity=critical').expect(200);
    expect(res.body.length).toBeGreaterThan(0);
    expect(res.body.every((a) => a.severity === 'critical')).toBe(true);

    const all = (await api.get('/api/anomalies').expect(200)).body;
    const times = all.map((a) => new Date(a.detected_at).getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  test('returns 400 for invalid filters', async () => {
    await api.get('/api/anomalies?severity=urgent').expect(400);
    await api.get('/api/anomalies?gym_id=abc').expect(400);
    await api.get('/api/anomalies?status=old').expect(400);
  });
});

describe('PATCH /api/anomalies/:id/dismiss', () => {
  test('returns 403 when the anomaly is critical', async () => {
    const breach = await openAnomaly(bandra, 'capacity_breach');
    const res = await api.patch(`/api/anomalies/${breach.id}/dismiss`).expect(403);
    expect(res.body.error).toMatch(/critical/i);
  });

  test('dismisses a warning and returns the updated record', async () => {
    const drop = await openAnomaly(saltLake, 'revenue_drop');
    const res = await api.patch(`/api/anomalies/${drop.id}/dismiss`).expect(200);
    expect(res.body).toEqual(expect.objectContaining({ id: drop.id, dismissed: true }));
  });

  test('returns 404 for an anomaly that does not exist', async () => {
    await api.patch(`/api/anomalies/${MISSING_ID}/dismiss`).expect(404);
  });

  test('returns 400 for an id that is not a UUID', async () => {
    await api.patch('/api/anomalies/123/dismiss').expect(400);
  });
});

describe('auto-resolve', () => {
  test('a capacity breach resolves by itself when occupancy drops below 85%', async () => {
    // Check out 40 of Bandra's 280 members: 240 / 300 = 80%.
    const { rows: closed } = await pool.query(
      `UPDATE checkins SET checked_out = NOW()
        WHERE id IN (SELECT id FROM checkins WHERE gym_id = $1 AND checked_out IS NULL LIMIT 40)
        RETURNING id`,
      [bandra.id],
    );

    try {
      const { resolved } = await runDetection();
      expect(resolved.map((a) => a.gym_id)).toContain(bandra.id);

      // Gone from the active list, still visible as resolved for 24 hours.
      expect(await openAnomaly(bandra, 'capacity_breach')).toBeUndefined();
      const recent = await api.get(`/api/anomalies?gym_id=${bandra.id}&status=recent`).expect(200);
      expect(recent.body.find((a) => a.type === 'capacity_breach')).toEqual(
        expect.objectContaining({ resolved: true, resolved_at: expect.any(String) }),
      );
    } finally {
      // Put the 40 members back inside, so later tests see the seeded state.
      await pool.query('UPDATE checkins SET checked_out = NULL WHERE id = ANY($1::bigint[])', [closed.map((r) => r.id)]);
    }
  });

  test('the background job runs a cycle on start and raises the breach again', async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    await startAnomalyDetector();
    stopAnomalyDetector();
    jest.restoreAllMocks();

    expect(await openAnomaly(bandra, 'capacity_breach')).toEqual(expect.objectContaining({ resolved: false }));
  });
});
