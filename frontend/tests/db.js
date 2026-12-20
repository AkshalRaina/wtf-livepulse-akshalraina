// Direct database access for the E2E tests that need to create a real condition
// in the data (e.g. an over-capacity gym). Uses the same Postgres as the app.
//
// Where the address comes from, first match wins:
//   1. DATABASE_URL in the environment
//   2. DATABASE_URL in the project's .env, then .env.example (local-dev defaults)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function readEnvFile(fileName) {
  const file = path.join(PROJECT_ROOT, fileName);
  if (!fs.existsSync(file)) return null;
  const match = fs.readFileSync(file, 'utf8').match(/^DATABASE_URL=(.+)$/m);
  return match ? match[1].trim() : null;
}

export function connect() {
  const url = process.env.DATABASE_URL || readEnvFile('.env') || readEnvFile('.env.example');
  return new pg.Pool({ connectionString: url, max: 2 });
}
