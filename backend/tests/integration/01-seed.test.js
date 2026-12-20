// The seeded test database matches the data specification (checks V1-V10).
const { pool } = require('./helpers');
const { seedIfEmpty, logValidation } = require('../../src/db/seeds/seed');

afterAll(() => pool.end());

beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

test('every post-seed validation check passes (V1-V10)', async () => {
  const results = await logValidation();
  const failed = results.filter((r) => !r.pass).map((r) => `${r.label}: ${r.value}`);
  expect(failed).toEqual([]);
});

test('seeding again does nothing, so restarts never duplicate data', async () => {
  await seedIfEmpty();
  const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM members');
  expect(rows[0].n).toBe(5000);
});
