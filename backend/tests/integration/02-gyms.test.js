// /api/gyms endpoints: list, live snapshot, analytics (spec §6.1, §9.2).
const { api, pool, gymByName, MISSING_ID } = require('./helpers');

afterAll(() => pool.end());

describe('GET /api/gyms', () => {
  test('returns all 10 seeded gyms with the required fields', async () => {
    const res = await api.get('/api/gyms').expect(200);

    expect(res.body).toHaveLength(10);
    for (const gym of res.body) {
      expect(gym).toEqual(expect.objectContaining({
        id: expect.any(String),
        name: expect.stringMatching(/^WTF Gyms — /),
        city: expect.any(String),
        capacity: expect.any(Number),
        current_occupancy: expect.any(Number),
        today_revenue: expect.any(Number),
        status: expect.any(String),
      }));
    }
  });

  test('shows the seeded capacity scenario: Bandra West is over 90% full', async () => {
    const res = await api.get('/api/gyms').expect(200);
    const bandra = res.body.find((g) => g.name.includes('Bandra'));
    expect(bandra.current_occupancy).toBe(280);
    expect(bandra.capacity_pct).toBeGreaterThan(90);
  });
});

describe('GET /api/gyms/:id/live', () => {
  test('returns occupancy, revenue, recent events and active anomalies in one response', async () => {
    const gym = await gymByName('Bandra');
    const res = await api.get(`/api/gyms/${gym.id}/live`).expect(200);

    expect(res.body).toEqual(expect.objectContaining({
      id: gym.id,
      name: gym.name,
      capacity: 300,
      current_occupancy: expect.any(Number),
      capacity_pct: expect.any(Number),
      today_revenue: expect.any(Number),
      recent_events: expect.any(Array),
      active_anomalies: expect.any(Array),
    }));
    expect(res.body.recent_events.length).toBeGreaterThan(0);
  });

  test('returns 400 for an id that is not a UUID', async () => {
    const res = await api.get('/api/gyms/not-a-uuid/live').expect(400);
    expect(res.body.error).toMatch(/id/);
  });

  test('returns 404 for a gym that does not exist', async () => {
    await api.get(`/api/gyms/${MISSING_ID}/live`).expect(404);
  });
});

describe('GET /api/gyms/:id/analytics', () => {
  test('returns the heatmap, revenue by plan, churn risk and new-vs-renewal mix', async () => {
    const gym = await gymByName('Bandra');
    const res = await api.get(`/api/gyms/${gym.id}/analytics?dateRange=30d`).expect(200);

    expect(res.body.heatmap.length).toBeGreaterThan(0);
    expect(res.body.revenue_by_plan.map((p) => p.plan_type).sort()).toEqual(['annual', 'monthly', 'quarterly']);
    expect(Array.isArray(res.body.churn_risk)).toBe(true);
    for (const member of res.body.churn_risk) {
      expect(['high', 'critical']).toContain(member.risk_level);
    }
    expect(res.body.new_vs_renewal).toEqual(expect.objectContaining({
      new_count: expect.any(Number), renewal_count: expect.any(Number),
      new_pct: expect.any(Number), renewal_pct: expect.any(Number),
    }));
  });

  test('a shorter date range never shows more revenue than a longer one', async () => {
    const gym = await gymByName('Bandra');
    const total = async (range) => {
      const res = await api.get(`/api/gyms/${gym.id}/analytics?dateRange=${range}`).expect(200);
      return res.body.revenue_by_plan.reduce((sum, p) => sum + p.revenue, 0);
    };
    expect(await total('7d')).toBeLessThanOrEqual(await total('90d'));
  });

  test('returns 400 for an unsupported dateRange', async () => {
    const gym = await gymByName('Bandra');
    await api.get(`/api/gyms/${gym.id}/analytics?dateRange=1y`).expect(400);
  });

  test('returns 404 for a gym that does not exist', async () => {
    await api.get(`/api/gyms/${MISSING_ID}/analytics`).expect(404);
  });
});
