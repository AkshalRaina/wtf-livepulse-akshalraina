// Business constants shared by services, jobs and tests.

// Plan prices in ₹ (data spec §5.1).
const PLAN_PRICES = { monthly: 1499, quarterly: 3999, annual: 11999 };

// Plan lengths in days.
const PLAN_DAYS = { monthly: 30, quarterly: 90, annual: 365 };

// Anomaly thresholds (assignment §3.3).
const ANOMALY = {
  quietMinutes: 120,       // zero_checkins: no check-in for 2 hours
  capacityBreachPct: 90,   // capacity_breach: fires above 90% full
  capacityClearPct: 85,    // ...and resolves below 85%
  revenueDropRatio: 0.7,   // revenue_drop: today at or below 70% of last week (a 30%+ drop)
  revenueClearRatio: 0.8,  // ...and resolves once back within 20%
};

// Severity of each anomaly type.
const SEVERITY = {
  zero_checkins: 'warning',
  capacity_breach: 'critical',
  revenue_drop: 'warning',
};

// Allowed dateRange values for analytics, in days.
const DATE_RANGES = { '7d': 7, '30d': 30, '90d': 90 };

// Allowed simulator speeds.
const SIM_SPEEDS = [1, 5, 10];

module.exports = { PLAN_PRICES, PLAN_DAYS, ANOMALY, SEVERITY, DATE_RANGES, SIM_SPEEDS };
