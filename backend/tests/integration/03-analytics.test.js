// /api/analytics endpoints, health check and general error handling.
const { api, pool } = require('./helpers');
const { refresh, startStatsRefresh, stopStatsRefresh } = require('../../src/jobs/refreshStats');

afterAll(() => pool.end());

describe('GET /api/analytics/cross-gym', () => {
  test('ranks all 10 gyms by 30-day revenue, highest first', async () => {
    const res = await api.get('/api/analytics/cross-gym').expect(200);

    expect(res.body).toHaveLength(10);
    expect(res.body[0]).toEqual(expect.objectContaining({
      gym_id: expect.any(String), gym_name: expect.any(String), total_revenue: expect.any(Number), rank: 1,
    }));
    const revenues = res.body.map((g) => g.total_revenue);
    expect(revenues).toEqual([...revenues].sort((a, b) => b - a));
  });
});

describe('GET /api/analytics/activity', () => {
  test('returns the latest events across all gyms, newest first', async () => {
    const res = await api.get('/api/analytics/activity').expect(200);

    expect(res.body.length).toBeGreaterThan(0);
    expect(res.body.length).toBeLessThanOrEqual(20);
    const times = res.body.map((e) => new Date(e.timestamp).getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });
});

describe('general', () => {
  test('GET /api/health returns ok', async () => {
    const res = await api.get('/api/health').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  test('unknown routes return a JSON 404', async () => {
    const res = await api.get('/api/nope').expect(404);
    expect(res.body.error).toBeDefined();
  });

  test('a malformed JSON body returns 400', async () => {
    await api.post('/api/simulator/start')
      .set('Content-Type', 'application/json')
      .send('{"speed": ')
      .expect(400);
  });

  test('the heatmap materialized view refreshes without errors', async () => {
    const logError = jest.spyOn(console, 'error').mockImplementation(() => {});
    await refresh();
    expect(logError).not.toHaveBeenCalled();
    logError.mockRestore();
  });

  test('the 15-minute refresh job can be started and stopped', () => {
    expect(() => { startStatsRefresh(); stopStatsRefresh(); }).not.toThrow();
  });
});
