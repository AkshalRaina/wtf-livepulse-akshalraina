// Works out which database the tests use.
// Tests never touch the live database: they use wtf_livepulse_test on the same
// Postgres server that `docker compose up` starts (published on localhost:5432).
//
// Where the server address comes from, first match wins:
//   1. DATABASE_URL in the environment
//   2. DATABASE_URL in the project's .env
//   3. DATABASE_URL in the project's .env.example (the local-dev defaults)
const fs = require('fs');
const path = require('path');

const TEST_DB = 'wtf_livepulse_test';
const PROJECT_ROOT = path.join(__dirname, '..', '..', '..');

// Reads DATABASE_URL from an env file in the project root, or null.
function readEnvFile(fileName) {
  const file = path.join(PROJECT_ROOT, fileName);
  if (!fs.existsSync(file)) return null;
  const match = fs.readFileSync(file, 'utf8').match(/^DATABASE_URL=(.+)$/m);
  return match ? match[1].trim() : null;
}

function serverUrl() {
  const url = process.env.DATABASE_URL || readEnvFile('.env') || readEnvFile('.env.example');
  if (!url) throw new Error('No DATABASE_URL found in the environment, .env or .env.example');
  return url;
}

// Same server and login, different database name.
function withDatabase(dbName) {
  const url = new URL(serverUrl());
  url.pathname = `/${dbName}`;
  return url.toString();
}

module.exports = {
  TEST_DB,
  testUrl: () => withDatabase(TEST_DB),
  adminUrl: () => withDatabase('postgres'), // used only to create/drop the test database
};
