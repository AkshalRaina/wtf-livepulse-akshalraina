// Read-side queries for the dashboard and analytics. Each query is written to
// hit an index from 002_indexes.sql; the comment above it names which one.
const pool = require('../db/pool');
const { HttpError } = require('../utils/http');

// Columns shared by the gym list and the live snapshot. Occupancy uses the partial
// index idx_checkins_live_occupancy; today's revenue uses idx_payments_gym_date.
const GYM_COLUMNS = `
  g.id, g.name, g.city, g.capacity, g.status, g.opens_at, g.closes_at,
  (SELECT COUNT(*) FROM checkins c
     WHERE c.gym_id = g.id AND c.checked_out IS NULL)::int AS current_occupancy,
  (SELECT COALESCE(SUM(p.amount), 0) FROM payments p
     WHERE p.gym_id = g.id AND p.paid_at >= CURRENT_DATE)::float8 AS today_revenue`;

// Adds capacity_pct (one decimal) to a gym row.
const withPct = (gym) => ({
  ...gym,
  capacity_pct: Math.round((gym.current_occupancy / gym.capacity) * 1000) / 10,
});

// All gyms with live occupancy and today's revenue, in one query (no N+1).
async function listGyms() {
  const { rows } = await pool.query(`SELECT ${GYM_COLUMNS} FROM gyms g ORDER BY g.name`);
  return rows.map(withPct);
}

// One gym with occupancy and revenue, or a 404.
async function getGym(gymId) {
  const { rows } = await pool.query(`SELECT ${GYM_COLUMNS} FROM gyms g WHERE g.id = $1`, [gymId]);
  if (!rows.length) throw new HttpError(404, 'Gym not found');
  return withPct(rows[0]);
}

// Latest check-ins, check-outs and payments, newest first: the activity feed.
// With gymId: one gym (idx_checkins_gym_time, idx_payments_gym_date).
// Without: all gyms, check-ins limited to the last day so the BRIN index applies.
async function getRecentEvents({ gymId = null, limit = 20 } = {}) {
  const { rows } = await pool.query(
    `SELECT * FROM (
       (SELECT 'CHECKIN_EVENT' AS type, c.gym_id, m.name AS member_name,
               c.checked_in AS timestamp, NULL::float8 AS amount
          FROM checkins c JOIN members m ON m.id = c.member_id
         WHERE ($1::uuid IS NULL OR c.gym_id = $1) AND c.checked_in > NOW() - INTERVAL '1 day'
         ORDER BY c.checked_in DESC LIMIT $2)
       UNION ALL
       (SELECT 'CHECKOUT_EVENT', c.gym_id, m.name, c.checked_out, NULL
          FROM checkins c JOIN members m ON m.id = c.member_id
         WHERE ($1::uuid IS NULL OR c.gym_id = $1) AND c.checked_in > NOW() - INTERVAL '1 day'
           AND c.checked_out IS NOT NULL AND c.checked_out <= NOW()
         ORDER BY c.checked_out DESC LIMIT $2)
       UNION ALL
       (SELECT 'PAYMENT_EVENT', p.gym_id, m.name, p.paid_at, p.amount::float8
          FROM payments p JOIN members m ON m.id = p.member_id
         WHERE ($1::uuid IS NULL OR p.gym_id = $1) AND p.paid_at <= NOW()
         ORDER BY p.paid_at DESC LIMIT $2)
     ) events
     JOIN (SELECT id, name AS gym_name FROM gyms) g ON g.id = events.gym_id
     ORDER BY timestamp DESC
     LIMIT $2`,
    [gymId, limit],
  );
  return rows.map(({ id, ...event }) => event);
}

// Unresolved anomalies for one gym (partial index idx_anomalies_active).
async function getActiveAnomalies(gymId) {
  const { rows } = await pool.query(
    `SELECT id, type, severity, message, dismissed, detected_at
       FROM anomalies WHERE gym_id = $1 AND resolved = FALSE
      ORDER BY detected_at DESC`,
    [gymId],
  );
  return rows;
}

// Everything the live dashboard needs for one gym, in a single response.
// The queries run in parallel on separate pool connections.
async function getLive(gymId) {
  const [gym, recent_events, active_anomalies] = await Promise.all([
    getGym(gymId),
    getRecentEvents({ gymId, limit: 20 }),
    getActiveAnomalies(gymId),
  ]);
  return { ...gym, recent_events, active_anomalies };
}

// Analytics for one gym: heatmap, revenue by plan, churn risk, new vs renewal.
async function getAnalytics(gymId, days) {
  await getGym(gymId); // 404 for unknown gyms
  const since = `${days} days`;

  const [heatmap, revenue, churn, mix] = await Promise.all([
    // 7-day heatmap from the materialized view (unique index on gym_id, ...)
    pool.query(
      `SELECT day_of_week, hour_of_day, checkin_count::int
         FROM gym_hourly_stats WHERE gym_id = $1
        ORDER BY day_of_week, hour_of_day`,
      [gymId],
    ),
    // Revenue per plan type; all three plans listed even with no sales
    pool.query(
      `SELECT plans.plan_type,
              COALESCE(SUM(p.amount), 0)::float8 AS revenue,
              COUNT(p.id)::int AS payments
         FROM (VALUES ('monthly'), ('quarterly'), ('annual')) AS plans(plan_type)
         LEFT JOIN payments p
           ON p.plan_type = plans.plan_type AND p.gym_id = $1
          AND p.paid_at >= NOW() - $2::interval
        GROUP BY plans.plan_type
        ORDER BY revenue DESC`,
      [gymId, since],
    ),
    // Churn risk: active members silent for 45+ days (partial index idx_members_churn_risk)
    pool.query(
      `SELECT id, name, last_checkin_at,
              CASE WHEN last_checkin_at < NOW() - INTERVAL '60 days' THEN 'critical' ELSE 'high' END AS risk_level
         FROM members
        WHERE status = 'active' AND gym_id = $1
          AND last_checkin_at < NOW() - INTERVAL '45 days'
        ORDER BY last_checkin_at`,
      [gymId],
    ),
    // Memberships sold: new joiners vs renewals
    pool.query(
      `SELECT COUNT(*) FILTER (WHERE payment_type = 'new')::int     AS new_count,
              COUNT(*) FILTER (WHERE payment_type = 'renewal')::int AS renewal_count
         FROM payments
        WHERE gym_id = $1 AND paid_at >= NOW() - $2::interval`,
      [gymId, since],
    ),
  ]);

  const { new_count, renewal_count } = mix.rows[0];
  const total = new_count + renewal_count;
  const pct = (n) => (total ? Math.round((n / total) * 1000) / 10 : 0);

  return {
    gym_id: gymId,
    date_range_days: days,
    heatmap: heatmap.rows,
    revenue_by_plan: revenue.rows,
    churn_risk: churn.rows,
    new_vs_renewal: {
      new_count,
      renewal_count,
      new_pct: pct(new_count),
      renewal_pct: pct(renewal_count),
    },
  };
}

// All gyms ranked by revenue in the last 30 days. The aggregate reads only the
// covering index idx_payments_date; gym names are joined after grouping.
async function getCrossGymRevenue() {
  const { rows } = await pool.query(
    `SELECT g.id AS gym_id, g.name AS gym_name,
            COALESCE(r.total, 0)::float8 AS total_revenue,
            RANK() OVER (ORDER BY COALESCE(r.total, 0) DESC)::int AS rank
       FROM gyms g
       LEFT JOIN (
         SELECT gym_id, SUM(amount) AS total
           FROM payments
          WHERE paid_at >= NOW() - INTERVAL '30 days'
          GROUP BY gym_id
       ) r ON r.gym_id = g.id
      ORDER BY total_revenue DESC`,
  );
  return rows;
}

module.exports = {
  listGyms,
  getGym,
  getLive,
  getRecentEvents,
  getAnalytics,
  getCrossGymRevenue,
};
