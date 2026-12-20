// /api/anomalies: list anomalies, dismiss warnings.
const express = require('express');
const anomalies = require('../services/anomalyService');
const { wrap, requireUuid, requireOneOf } = require('../utils/http');

const router = express.Router();

// GET /api/anomalies?gym_id=&severity=warning|critical&status=active|recent
// active (default): unresolved. recent: also resolved in the last 24 hours.
router.get('/', wrap(async (req, res) => {
  const { gym_id: gymId, severity, status } = req.query;
  res.json(await anomalies.listAnomalies({
    gymId: gymId ? requireUuid(gymId, 'gym_id') : null,
    severity: requireOneOf(severity, ['warning', 'critical'], 'severity', null),
    status: requireOneOf(status, ['active', 'recent'], 'status', 'active'),
  }));
}));

// PATCH /api/anomalies/:id/dismiss: warnings only; 403 for critical
router.patch('/:id/dismiss', wrap(async (req, res) => {
  const id = requireUuid(req.params.id, 'id');
  res.json(await anomalies.dismissAnomaly(id));
}));

module.exports = router;
