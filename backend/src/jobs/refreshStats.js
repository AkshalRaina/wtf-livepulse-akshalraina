// Background job: refreshes the heatmap materialized view every 15 minutes.
// CONCURRENTLY lets reads continue during the refresh (needs the view's unique index).
const pool = require('../db/pool');

const INTERVAL_MS = 15 * 60 * 1000;
let timer = null;

async function refresh() {
  try {
    await pool.query('REFRESH MATERIALIZED VIEW CONCURRENTLY gym_hourly_stats');
  } catch (err) {
    console.error('[stats] Heatmap refresh failed:', err.message);
  }
}

function startStatsRefresh() {
  if (!timer) timer = setInterval(refresh, INTERVAL_MS);
}

function stopStatsRefresh() {
  clearInterval(timer);
  timer = null;
}

module.exports = { startStatsRefresh, stopStatsRefresh, refresh };
