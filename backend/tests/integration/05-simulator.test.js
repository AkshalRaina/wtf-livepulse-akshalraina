// /api/simulator endpoints (spec §3.4, §6.1, §9.2). Runs last among the REST
// tests because reset closes every open check-in.
const { api, pool } = require('./helpers');
const { stopSimulator } = require('../../src/jobs/simulator');

afterAll(async () => {
  stopSimulator();
  await pool.end();
});

describe('POST /api/simulator/start', () => {
  test('returns { status: "running", speed } and writes check-ins to the database', async () => {
    const startedAt = new Date();
    const res = await api.post('/api/simulator/start').send({ speed: 1 }).expect(200);
    expect(res.body).toEqual({ status: 'running', speed: 1 });

    // The first tick runs immediately and always includes a check-in.
    const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM checkins WHERE checked_in >= $1', [startedAt]);
    expect(rows[0].n).toBeGreaterThanOrEqual(1);
  });

  test('changes speed while running', async () => {
    const res = await api.post('/api/simulator/start').send({ speed: 10 }).expect(200);
    expect(res.body).toEqual({ status: 'running', speed: 10 });
  });

  test('returns 400 for a speed other than 1, 5 or 10', async () => {
    await api.post('/api/simulator/start').send({ speed: 3 }).expect(400);
    await api.post('/api/simulator/start').send({ speed: 'fast' }).expect(400);
  });
});

describe('POST /api/simulator/stop and GET /api/simulator/status', () => {
  test('stop pauses the simulator and status reports it', async () => {
    const res = await api.post('/api/simulator/stop').expect(200);
    expect(res.body.status).toBe('paused');

    const status = await api.get('/api/simulator/status').expect(200);
    expect(status.body.status).toBe('paused');
  });
});

describe('POST /api/simulator/reset', () => {
  test('returns { status: "reset" }, closes all open check-ins and keeps history', async () => {
    const before = await pool.query('SELECT COUNT(*)::int AS n FROM checkins');

    const res = await api.post('/api/simulator/reset').expect(200);
    expect(res.body.status).toBe('reset');
    expect(res.body.closed_checkins).toBeGreaterThan(0);

    const open = await pool.query('SELECT COUNT(*)::int AS n FROM checkins WHERE checked_out IS NULL');
    const after = await pool.query('SELECT COUNT(*)::int AS n FROM checkins');
    expect(open.rows[0].n).toBe(0);
    expect(after.rows[0].n).toBe(before.rows[0].n); // history preserved
  });
});
