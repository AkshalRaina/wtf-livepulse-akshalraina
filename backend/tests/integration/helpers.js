// Shared helpers for the integration tests: a Supertest client for the Express
// app (no port is opened) and the pool connected to the seeded test database.
const request = require('supertest');
const { createApp } = require('../../src/app');
const pool = require('../../src/db/pool');

const api = request(createApp());

// Looks up a seeded gym by part of its name, e.g. 'Bandra'.
async function gymByName(part) {
  const { rows } = await pool.query('SELECT * FROM gyms WHERE name ILIKE $1', [`%${part}%`]);
  return rows[0];
}

const MISSING_ID = '00000000-0000-4000-8000-000000000000'; // valid UUID, no such row

module.exports = { api, pool, gymByName, MISSING_ID };
