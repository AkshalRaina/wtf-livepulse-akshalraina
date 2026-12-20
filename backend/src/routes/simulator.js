// /api/simulator: start, pause, reset and status of the data simulator.
const express = require('express');
const simulator = require('../jobs/simulator');
const { SIM_SPEEDS } = require('../constants');
const { wrap, HttpError } = require('../utils/http');

const router = express.Router();

// POST /api/simulator/start  body: { speed: 1 | 5 | 10 } (default 1)
router.post('/start', wrap(async (req, res) => {
  const speed = req.body?.speed ?? 1;
  if (!SIM_SPEEDS.includes(speed)) {
    throw new HttpError(400, `speed must be one of: ${SIM_SPEEDS.join(', ')}`);
  }
  res.json(await simulator.startSimulator(speed));
}));

// POST /api/simulator/stop: pause
router.post('/stop', (req, res) => {
  res.json(simulator.stopSimulator());
});

// POST /api/simulator/reset: stop and close all open check-ins (history kept)
router.post('/reset', wrap(async (req, res) => {
  res.json(await simulator.resetSimulator());
}));

// GET /api/simulator/status: { status, speed } for the control panel
router.get('/status', (req, res) => {
  res.json(simulator.getStatus());
});

module.exports = router;
