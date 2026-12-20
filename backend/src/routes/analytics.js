// /api/analytics: cross-gym analytics and the activity feed.
const express = require('express');
const stats = require('../services/statsService');
const { wrap } = require('../utils/http');

const router = express.Router();

// GET /api/analytics/cross-gym: all gyms ranked by revenue, last 30 days
router.get('/cross-gym', wrap(async (req, res) => {
  res.json(await stats.getCrossGymRevenue());
}));

// GET /api/analytics/activity: last 20 events across all gyms (fills the feed on load)
router.get('/activity', wrap(async (req, res) => {
  res.json(await stats.getRecentEvents({ limit: 20 }));
}));

module.exports = router;
