// Runs once before the integration tests:
//   1. drops and recreates the wtf_livepulse_test database
//   2. applies the migrations (001, 002, 003) in order
//   3. seeds it with the full 90-day dataset, exactly as the app does on startup (~10s)
// So every run starts from the same seeded baseline.
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { TEST_DB, testUrl, adminUrl } = require('./db-url');

const MIGRATIONS_DIR = path.join(__dirname, '..', '..', 'src', 'db', 'migrations');

async function recreateDatabase() {
  const admin = new Client({ connectionString: adminUrl() });
  const host = new URL(adminUrl()).host;
  try {
    await admin.connect();
  } catch (err) {
    // A login error means some other Postgres (e.g. a local install) owns the port.
    const otherServer = /role .* does not exist|password authentication failed/.test(err.message);
    throw new Error(otherServer
      ? `A different Postgres is answering on ${host}, not the one from docker compose. `
        + 'Stop the local Postgres (e.g. brew services stop postgresql), or set DATABASE_URL '
        + `to the Docker database.\n(${err.message})`
      : `Integration tests need Postgres on ${host}. Start the stack first with: docker compose up\n(${err.message})`);
  }
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${TEST_DB}`);
  await admin.end();
}

async function runMigrations() {
  const db = new Client({ connectionString: testUrl() });
  await db.connect();
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    await db.query(fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
  await db.end();
}

async function seed() {
  process.env.DATABASE_URL = testUrl();
  const { seedIfEmpty } = require('../../src/db/seeds/seed');
  const pool = require('../../src/db/pool');
  const log = console.log;
  console.log = () => {}; // keep the seed's progress lines out of the test output
  try {
    await seedIfEmpty();
  } finally {
    console.log = log;
    await pool.end();
  }
}

module.exports = async () => {
  await recreateDatabase();
  await runMigrations();
  await seed();
};
