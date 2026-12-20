// Anomaly detection (assignment §3.3): three rules, checked for every gym.
// The rules are pure functions so they can be unit tested without a database.
const pool = require('../db/pool');
const { ANOMALY, SEVERITY } = require('../constants');
const { HttpError } = require('../utils/http');
const { broadcast } = require('../websocket/server');

// --- Rules -------------------------------------------------------------------
// Each returns 'trigger', 'resolve' or null (no change).

// zero_checkins: an active gym, open for 2+ hours today, with no check-in in the
// last 2 hours. Opening hours come from the gym's own opens_at/closes_at.
// Resolves as soon as a check-in is recorded.
function checkZeroCheckins(gym) {
  const quiet = gym.minutes_since_checkin === null
    || gym.minutes_since_checkin >= ANOMALY.quietMinutes;
  if (!quiet) return 'resolve';
  const operating = gym.status === 'active'
    && gym.minutes_open >= ANOMALY.quietMinutes
    && gym.before_close;
  return operating ? 'trigger' : null;
}

// capacity_breach: more than 90% full; resolves below 85%.
function checkCapacity(gym) {
  const pct = (gym.occupancy / gym.capacity) * 100;
  if (pct > ANOMALY.capacityBreachPct) return 'trigger';
  if (pct < ANOMALY.capacityClearPct) return 'resolve';
  return null;
}

// revenue_drop: today's revenue 30%+ below the same weekday last week;
// resolves once back within 20%. Both sides cover midnight up to the current
// time of day, so a half-finished day is not compared with a full one.
function checkRevenueDrop(gym) {
  const { today_revenue: today, last_week_revenue: lastWeek } = gym;
  if (lastWeek <= 0) return 'resolve';
  if (today <= lastWeek * ANOMALY.revenueDropRatio) return 'trigger';
  if (today >= lastWeek * ANOMALY.revenueClearRatio) return 'resolve';
  return null;
}

// Human-readable message for a new anomaly.
function describe(type, gym) {
  const pct = Math.round((gym.occupancy / gym.capacity) * 100);
  const rupees = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;
  switch (type) {
    case 'zero_checkins':
      return `${gym.name}: no check-ins in the last 2 hours during operating hours`;
    case 'capacity_breach':
      return `${gym.name}: at ${pct}% capacity (${gym.occupancy}/${gym.capacity})`;
    default:
      return `${gym.name}: today's revenue ${rupees(gym.today_revenue)} vs `
        + `${rupees(gym.last_week_revenue)} same day last week`;
  }
}

const RULES = {
  zero_checkins: checkZeroCheckins,
  capacity_breach: checkCapacity,
  revenue_drop: checkRevenueDrop,
};

// Runs every rule on every gym and splits the results into new and cleared anomalies.
function evaluate(gyms) {
  const triggers = [];
  const resolves = [];
  for (const gym of gyms) {
    for (const [type, rule] of Object.entries(RULES)) {
      const result = rule(gym);
      if (result === 'trigger') triggers.push({ gym, type });
      if (result === 'resolve') resolves.push({ gym, type });
    }
  }
  return { triggers, resolves };
}

// --- Database ------------------------------------------------------------------

// Current state of every gym in one query. Each subquery uses an index:
// occupancy -> idx_checkins_live_occupancy, last check-in -> idx_checkins_gym_time,
// revenue -> idx_payments_gym_date. Times are worked out in the database's timezone.
async function loadGymStates() {
  const { rows } = await pool.query(`
    SELECT g.id, g.name, g.capacity, g.status,
      EXTRACT(EPOCH FROM LOCALTIME - g.opens_at) / 60 AS minutes_open,
      LOCALTIME < g.closes_at AS before_close,
      (SELECT COUNT(*) FROM checkins c
         WHERE c.gym_id = g.id AND c.checked_out IS NULL)::int AS occupancy,
      (SELECT EXTRACT(EPOCH FROM NOW() - MAX(c.checked_in)) / 60 FROM checkins c
         WHERE c.gym_id = g.id)::float8 AS minutes_since_checkin,
      (SELECT COALESCE(SUM(p.amount), 0) FROM payments p
         WHERE p.gym_id = g.id AND p.paid_at >= CURRENT_DATE
           AND p.paid_at <= NOW())::float8 AS today_revenue,
      (SELECT COALESCE(SUM(p.amount), 0) FROM payments p
         WHERE p.gym_id = g.id AND p.paid_at >= CURRENT_DATE - 7
           AND p.paid_at <= NOW() - INTERVAL '7 days')::float8 AS last_week_revenue
    FROM gyms g`);
  return rows.map((row) => ({ ...row, minutes_open: Number(row.minutes_open) }));
}

// Inserts new anomalies in one statement. The unique partial index
// uq_anomalies_one_open_per_type skips any gym/type that is already open.
async function insertAnomalies(triggers) {
  if (!triggers.length) return [];
  const { rows } = await pool.query(
    `INSERT INTO anomalies (gym_id, type, severity, message)
     SELECT * FROM unnest($1::uuid[], $2::text[], $3::text[], $4::text[])
     ON CONFLICT (gym_id, type) WHERE resolved = FALSE DO NOTHING
     RETURNING id, gym_id, type, severity, message, detected_at`,
    [
      triggers.map((t) => t.gym.id),
      triggers.map((t) => t.type),
      triggers.map((t) => SEVERITY[t.type]),
      triggers.map((t) => describe(t.type, t.gym)),
    ],
  );
  return rows;
}

// Marks open anomalies as resolved in one statement.
async function resolveAnomalies(resolves) {
  if (!resolves.length) return [];
  const { rows } = await pool.query(
    `UPDATE anomalies a SET resolved = TRUE, resolved_at = NOW()
       FROM unnest($1::uuid[], $2::text[]) AS r(gym_id, type)
      WHERE a.gym_id = r.gym_id AND a.type = r.type AND a.resolved = FALSE
      RETURNING a.id, a.gym_id, a.resolved_at`,
    [resolves.map((r) => r.gym.id), resolves.map((r) => r.type)],
  );
  return rows;
}

// One detection cycle: evaluate, write changes, broadcast them.
async function runDetection() {
  const gyms = await loadGymStates();
  const { triggers, resolves } = evaluate(gyms);
  const [created, resolved] = await Promise.all([
    insertAnomalies(triggers),
    resolveAnomalies(resolves),
  ]);

  const gymNames = Object.fromEntries(gyms.map((g) => [g.id, g.name]));
  for (const a of created) {
    broadcast('ANOMALY_DETECTED', {
      anomaly_id: a.id,
      gym_id: a.gym_id,
      gym_name: gymNames[a.gym_id],
      anomaly_type: a.type,
      severity: a.severity,
      message: a.message,
      detected_at: a.detected_at,
    });
  }
  for (const a of resolved) {
    broadcast('ANOMALY_RESOLVED', { anomaly_id: a.id, gym_id: a.gym_id, resolved_at: a.resolved_at });
  }
  return { created, resolved };
}

// --- API -------------------------------------------------------------------------

// Anomalies newest first. status 'active' (default): unresolved only.
// status 'recent': also those resolved in the last 24 hours; older ones count as archived.
async function listAnomalies({ gymId = null, severity = null, status = 'active' } = {}) {
  const { rows } = await pool.query(
    `SELECT a.id, a.gym_id, g.name AS gym_name, a.type, a.severity, a.message,
            a.resolved, a.dismissed, a.detected_at, a.resolved_at
       FROM anomalies a JOIN gyms g ON g.id = a.gym_id
      WHERE (a.resolved = FALSE
             OR ($3 = 'recent' AND a.resolved_at > NOW() - INTERVAL '24 hours'))
        AND ($1::uuid IS NULL OR a.gym_id = $1)
        AND ($2::text IS NULL OR a.severity = $2)
      ORDER BY a.detected_at DESC`,
    [gymId, severity, status],
  );
  return rows;
}

// Dismisses a warning. 404 if missing, 403 if critical.
async function dismissAnomaly(id) {
  const { rows } = await pool.query('SELECT severity FROM anomalies WHERE id = $1', [id]);
  if (!rows.length) throw new HttpError(404, 'Anomaly not found');
  if (rows[0].severity === 'critical') {
    throw new HttpError(403, 'Critical anomalies cannot be dismissed');
  }
  const { rows: [updated] } = await pool.query(
    `UPDATE anomalies SET dismissed = TRUE WHERE id = $1
     RETURNING id, gym_id, type, severity, message, resolved, dismissed, detected_at, resolved_at`,
    [id],
  );
  return updated;
}

module.exports = {
  checkZeroCheckins,
  checkCapacity,
  checkRevenueDrop,
  evaluate,
  describe,
  runDetection,
  listAnomalies,
  dismissAnomaly,
};
