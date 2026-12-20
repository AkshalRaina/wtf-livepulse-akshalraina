// Seeds the database on first startup. Does nothing if gyms already exist,
// so running it again never creates duplicates.
// Run on its own with: npm run seed
const fs = require('fs');
const path = require('path');
const pool = require('../pool');

async function isDatabaseSeeded() {
  const { rows } = await pool.query('SELECT COUNT(*)::int AS gym_count FROM gyms');
  return rows[0].gym_count > 0;
}

async function runSeedSql() {
  const seedSql = fs.readFileSync(path.join(__dirname, 'seed.sql'), 'utf8');
  const client = await pool.connect();
  // seed.sql reports progress with RAISE NOTICE; show it in the Docker logs.
  const printNotice = (notice) => console.log(notice.message);
  client.on('notice', printNotice);
  try {
    await client.query(seedSql);
  } finally {
    client.off('notice', printNotice);
    // Close this connection instead of returning it to the pool,
    // so the temporary tables and functions from seed.sql are dropped with it.
    client.release(true);
  }
}

// The post-seed checklist from the data specification (section 8), plus the
// other checks it asks for. Printed so reviewers can see the results in the logs.
const VALIDATION_CHECKS = [
  ['V1 gyms', 'SELECT COUNT(*) FROM gyms', (n) => n === 10, 'exactly 10'],
  ['V2 members', 'SELECT COUNT(*) FROM members', (n) => n === 5000, 'exactly 5,000'],
  ['V3 active members', "SELECT COUNT(*) FROM members WHERE status = 'active'",
    (n) => n >= 4100 && n <= 4400, '4,100-4,400'],
  ['V4 check-ins', 'SELECT COUNT(*) FROM checkins', (n) => n >= 250000 && n <= 300000, '250,000-300,000'],
  ['V5 open check-ins', 'SELECT COUNT(*) FROM checkins WHERE checked_out IS NULL',
    (n) => n >= 100 && n <= 350, '100-350'],
  ['V6 payments', 'SELECT COUNT(*) FROM payments', (n) => n >= 5000 && n <= 6000, '5,000-6,000'],
  ['V7 churn risk', "SELECT COUNT(*) FROM members WHERE last_checkin_at < NOW() - INTERVAL '45 days' AND status = 'active'",
    (n) => n >= 230, 'at least 230'],
  ['V8 Bandra open', "SELECT COUNT(*) FROM checkins WHERE gym_id = (SELECT id FROM gyms WHERE name ILIKE '%Bandra%') AND checked_out IS NULL",
    (n) => n >= 270 && n <= 300, '270-300'],
  ['V9 Velachery open', "SELECT COUNT(*) FROM checkins WHERE gym_id = (SELECT id FROM gyms WHERE name ILIKE '%Velachery%') AND checked_out IS NULL",
    (n) => n === 0, '0'],
  ['V10 Bandra 30-day revenue', "SELECT SUM(amount) FROM payments WHERE gym_id = (SELECT id FROM gyms WHERE name ILIKE '%Bandra%') AND paid_at >= NOW() - INTERVAL '30 days'",
    (n) => n >= 350000 && n <= 550000, '₹3,50,000-₹5,50,000'],
  ['last_checkin_at matches check-ins',
    `SELECT COUNT(*) FROM members m
     WHERE m.last_checkin_at IS DISTINCT FROM (SELECT MAX(checked_in) FROM checkins c WHERE c.member_id = m.id)`,
    (n) => n === 0, '0 mismatches'],
  ['Velachery last check-in age (minutes)',
    "SELECT EXTRACT(EPOCH FROM NOW() - MAX(checked_in)) / 60 FROM checkins WHERE gym_id = (SELECT id FROM gyms WHERE name ILIKE '%Velachery%')",
    (n) => n >= 130, 'at least 130'],
];

// Runs every check, prints PASS/FAIL, and returns the results (used by the tests).
async function logValidation() {
  console.log('[seed] Validation (data specification, section 8):');
  const results = [];
  for (const [label, sql, passes, expected] of VALIDATION_CHECKS) {
    const { rows } = await pool.query(sql);
    const value = Number(Object.values(rows[0])[0]);
    const pass = passes(value);
    console.log(`[seed]   ${pass ? 'PASS' : 'FAIL'}  ${label}: ${Math.round(value)} (expected ${expected})`);
    results.push({ label, value, pass });
  }
  return results;
}

async function seedIfEmpty() {
  if (await isDatabaseSeeded()) {
    console.log('[seed] Database already seeded, skipping.');
    return;
  }

  console.log('[seed] Empty database, seeding...');
  const startedAt = Date.now();

  await runSeedSql();
  await pool.query('REFRESH MATERIALIZED VIEW gym_hourly_stats');
  // Update planner statistics so the new indexes are chosen over Seq Scans.
  await pool.query('VACUUM ANALYZE');

  console.log(`[seed] Done in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
  await logValidation();
}

module.exports = { seedIfEmpty, logValidation };

// Allow running directly: node src/db/seeds/seed.js
if (require.main === module) {
  seedIfEmpty()
    .catch((error) => {
      console.error('[seed] Failed:', error);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
