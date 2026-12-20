// /api/gyms: gym list, live snapshot, per-gym analytics.
const express = require('express');
const stats = require('../services/statsService');
const { DATE_RANGES } = require('../constants');
const { wrap, requireUuid, requireOneOf } = require('../utils/http');

const router = express.Router();

// GET /api/gyms: all gyms with current occupancy and today's revenue
router.get('/', wrap(async (req, res) => {
  res.json(await stats.listGyms());
}));

// GET /api/gyms/:id/live: occupancy, revenue, recent events, active anomalies
router.get('/:id/live', wrap(async (req, res) => {
  const gymId = requireUuid(req.params.id, 'id');
  res.json(await stats.getLive(gymId));
}));

// GET /api/gyms/:id/analytics?dateRange=7d|30d|90d (default 30d)
router.get('/:id/analytics', wrap(async (req, res) => {
  const gymId = requireUuid(req.params.id, 'id');
  const range = requireOneOf(req.query.dateRange, Object.keys(DATE_RANGES), 'dateRange', '30d');
  res.json(await stats.getAnalytics(gymId, DATE_RANGES[range]));
}));

module.exports = router;
