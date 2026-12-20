// End-to-end tests (spec §9.3), run in a real headless browser against the
// running app. The simulator is paused before and after each test so every
// test starts from the same state.
import { test, expect } from '@playwright/test';
import { connect } from './db.js';

// The "Live" connection indicator in the top navigation bar.
const liveDot = (page) => page.getByRole('banner').getByTestId('live-dot');

test.beforeEach(async ({ request }) => {
  await request.post('/api/simulator/stop');
});

test.afterEach(async ({ request }) => {
  await request.post('/api/simulator/stop');
});

test('dashboard loads and shows all gyms without errors', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));

  await page.goto('/');

  // All 10 gyms are listed in the gym selector.
  await expect(page.getByTestId('gym-select').locator('option')).toHaveCount(10);
  // The live WebSocket connection is up.
  await expect(liveDot(page)).toHaveAttribute('data-connected', 'true');
  // The occupancy counter shows a number.
  await expect(page.getByTestId('occupancy-value')).toHaveText(/^\d+$/);

  // No empty or broken values anywhere on the page.
  await expect(page.locator('body')).not.toContainText(/undefined|NaN/);
  expect(errors).toEqual([]);
});

test('switching gym in the dropdown updates the occupancy count', async ({ page, request }) => {
  const gyms = await (await request.get('/api/gyms')).json();
  await page.goto('/');

  for (const name of ['Bandra West', 'Velachery', 'Lajpat Nagar']) {
    const gym = gyms.find((g) => g.name.includes(name));
    const live = await (await request.get(`/api/gyms/${gym.id}/live`)).json();

    await page.getByTestId('gym-select').selectOption(gym.id);
    await expect(page.getByTestId('occupancy-value')).toHaveText(String(live.current_occupancy));
  }
});

test('a new anomaly in the database increments the anomaly badge', async ({ page, request }) => {
  test.setTimeout(120_000); // the detector runs every 30 seconds: raise + resolve
  const db = connect();
  const activeAnomalies = async () => (await request.get('/api/anomalies')).json();

  // Use a gym with room for a new capacity breach (none open there yet).
  const gyms = await (await request.get('/api/gyms')).json();
  const open = await activeAnomalies();
  const gym = ['Lajpat Nagar', 'Powai', 'Indiranagar']
    .map((name) => gyms.find((g) => g.name.includes(name)))
    .find((g) => !open.some((a) => a.gym_id === g.id && a.type === 'capacity_breach'));
  const isOurs = (a) => a.gym_id === gym.id && a.type === 'capacity_breach';

  await page.goto('/');
  await expect(liveDot(page)).toHaveAttribute('data-connected', 'true');
  const badge = page.getByTestId('anomaly-badge');
  const badgeCount = async () => ((await badge.count()) ? Number(await badge.innerText()) : 0);

  // True once the badge (fed only by WebSocket events) matches the active anomalies
  // in the database, and our anomaly is (or is no longer) among them. Comparing
  // with the live count keeps the test correct if another anomaly resolves meanwhile.
  const badgeMatches = (ours) => async () => {
    const active = await activeAnomalies();
    return active.some(isOurs) === ours && (await badgeCount()) === active.length;
  };

  // Starting point: the badge shows the current active anomalies, ours not among them.
  await expect.poll(badgeMatches(false)).toBe(true);
  const before = await badgeCount();

  // Fill the gym past 90% of capacity with real check-ins.
  const needed = Math.ceil(gym.capacity * 0.92) - gym.current_occupancy;
  const { rows } = await db.query(
    `INSERT INTO checkins (member_id, gym_id, checked_in)
     SELECT m.id, m.gym_id, NOW() FROM members m
      WHERE m.gym_id = $1 AND m.status = 'active'
        AND NOT EXISTS (SELECT 1 FROM checkins c WHERE c.member_id = m.id AND c.checked_out IS NULL)
      LIMIT $2
     RETURNING id`,
    [gym.id, needed],
  );

  try {
    // The detector writes a capacity_breach anomaly and pushes it to the browser:
    // the badge now counts it (before + 1, unless another anomaly resolved meanwhile).
    await expect.poll(badgeMatches(true), { timeout: 45_000 }).toBe(true);
    expect(await badgeCount()).toBeGreaterThanOrEqual(1);
    if ((await activeAnomalies()).length > before) expect(await badgeCount()).toBe(before + 1);
  } finally {
    // Remove the test check-ins again.
    await db.query('DELETE FROM checkins WHERE id = ANY($1::bigint[])', [rows.map((r) => r.id)]);
    await db.end();
  }

  // With the gym back under 85%, the anomaly auto-resolves and the badge goes back
  // down. Waiting for this also leaves a clean state for the next run.
  await expect.poll(badgeMatches(false), { timeout: 45_000 }).toBe(true);
});

// Runs last: the simulator's check-ins can resolve other anomalies.
test('starting the simulator puts a new check-in in the activity feed within 2 seconds', async ({ page }) => {
  await page.goto('/');
  await expect(liveDot(page)).toHaveAttribute('data-connected', 'true');

  const items = page.getByTestId('feed-item');
  const before = new Set(await items.allInnerTexts());

  await page.getByTestId('sim-toggle').click();

  // A check-in that was not in the feed before appears, pushed over WebSocket.
  // (The feed shows the label in capitals via CSS, so match case-insensitively.)
  await expect.poll(async () => {
    const now = await items.allInnerTexts();
    return now.some((text) => /^check-in/i.test(text) && !before.has(text));
  }, { timeout: 2000 }).toBe(true);
});
