// Runs before every test file: points the backend's pool at the test database.
// It must run before src/db/pool.js is first required, which reads DATABASE_URL.
const { testUrl } = require('./db-url');

process.env.DATABASE_URL = testUrl();
