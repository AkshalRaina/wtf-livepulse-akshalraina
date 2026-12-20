// Backend entry point: seeds the database if empty, then serves the REST API and
// WebSocket on one port and starts the background jobs.
const http = require('http');
const express = require('express');
const pool = require('./db/pool');
const { seedIfEmpty } = require('./db/seeds/seed');
const { initWebSocket, closeWebSocket } = require('./websocket/server');
const { startAnomalyDetector, stopAnomalyDetector } = require('./jobs/anomalyDetector');
const { startStatsRefresh, stopStatsRefresh } = require('./jobs/refreshStats');
const { startSimulator, stopSimulator } = require('./jobs/simulator');
const { notFound, errorHandler } = require('./utils/http');

const PORT = Number(process.env.PORT) || 3001;

// Builds the Express app (exported separately so tests can use it without listening).
function createApp() {
  const app = express();
  app.use(express.json());

  // The frontend is served from another port, so allow cross-origin calls.
  app.use((req, res, next) => {
    res.set({
      'Access-Control-Allow-Origin': process.env.CORS_ORIGIN || '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
  app.use('/api/gyms', require('./routes/gyms'));
  app.use('/api/analytics', require('./routes/analytics'));
  app.use('/api/anomalies', require('./routes/anomalies'));
  app.use('/api/simulator', require('./routes/simulator'));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

// On first launch Postgres runs the migrations on a socket-only server, so the
// healthcheck can pass before TCP connections work. Retry until they do.
async function waitForDb(tries = 30) {
  for (let i = 1; ; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      if (i >= tries) throw err;
      console.log(`[server] Waiting for database (${i}/${tries}): ${err.message}`);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

// Seeds, starts the HTTP + WebSocket server, then the jobs.
async function start() {
  await waitForDb();
  await seedIfEmpty();

  const server = http.createServer(createApp());
  initWebSocket(server);
  await new Promise((resolve) => server.listen(PORT, resolve));
  console.log(`[server] Listening on port ${PORT} (REST /api, WebSocket /ws)`);

  await startAnomalyDetector();
  startStatsRefresh();
  // Paused by default so the seeded scenarios are visible on first load.
  if (process.env.SIMULATOR_AUTOSTART === 'true') await startSimulator(1);

  // Graceful shutdown on docker stop / Ctrl+C.
  const shutdown = () => {
    console.log('[server] Shutting down...');
    stopSimulator();
    stopAnomalyDetector();
    stopStatsRefresh();
    closeWebSocket();
    server.close(() => pool.end().then(() => process.exit(0)));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (require.main === module) {
  start().catch((err) => {
    console.error('[server] Failed to start:', err);
    process.exit(1);
  });
}

module.exports = { createApp };
