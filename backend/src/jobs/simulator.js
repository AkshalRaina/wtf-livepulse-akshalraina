// Background job: the simulator loop. Ticks every 2 seconds while running;
// speed (1x / 5x / 10x) multiplies the events per tick.
const { runTick, loadGyms, resetLiveData } = require('../services/simulatorService');

const TICK_MS = 2000;
const state = { running: false, speed: 1, timer: null, gyms: [], busy: false };

// One tick. Skipped if the previous one is still writing.
async function tick(first = false) {
  if (state.busy) return;
  state.busy = true;
  try {
    await runTick({ speed: state.speed, gyms: state.gyms, first });
  } catch (err) {
    console.error('[simulator] Tick failed:', err.message);
  } finally {
    state.busy = false;
  }
}

// Starts (or changes speed while running). The first tick runs immediately.
async function startSimulator(speed = 1) {
  state.speed = speed;
  if (state.running) return getStatus();
  state.gyms = await loadGyms();
  state.running = true;
  state.timer = setInterval(() => tick(), TICK_MS);
  await tick(true);
  return getStatus();
}

// Pauses the loop.
function stopSimulator() {
  clearInterval(state.timer);
  state.timer = null;
  state.running = false;
  return getStatus();
}

// Stops the loop and closes all open check-ins.
async function resetSimulator() {
  stopSimulator();
  const closed = await resetLiveData();
  return { status: 'reset', closed_checkins: closed };
}

function getStatus() {
  return { status: state.running ? 'running' : 'paused', speed: state.speed };
}

module.exports = { startSimulator, stopSimulator, resetSimulator, getStatus };
