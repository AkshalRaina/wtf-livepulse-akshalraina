// Background job: runs anomaly detection now and then every 30 seconds.
const { runDetection } = require('../services/anomalyService');

const INTERVAL_MS = 30 * 1000;
let timer = null;

// One cycle; errors are logged so one bad cycle never stops the job.
async function cycle() {
  try {
    const { created, resolved } = await runDetection();
    if (created.length || resolved.length) {
      console.log(`[anomaly] ${created.length} detected, ${resolved.length} resolved`);
    }
  } catch (err) {
    console.error('[anomaly] Detection failed:', err.message);
  }
}

// Starts the job; the first cycle runs immediately.
async function startAnomalyDetector() {
  if (timer) return;
  timer = setInterval(cycle, INTERVAL_MS);
  await cycle();
}

function stopAnomalyDetector() {
  clearInterval(timer);
  timer = null;
}

module.exports = { startAnomalyDetector, stopAnomalyDetector };
