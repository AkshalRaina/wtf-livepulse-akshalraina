// Data simulator (assignment §3.4): every tick it checks members in and out and
// records payments, writing straight to PostgreSQL and broadcasting each event.
// planTick() decides what happens and is pure, so it can be unit tested;
// runTick() writes it to the database.
const pool = require('../db/pool');
const { PLAN_PRICES, PLAN_DAYS } = require('../constants');
const { broadcast } = require('../websocket/server');

const CHECKINS_PER_TICK = 1.2;  // at peak traffic and 1x speed
const PAYMENTS_PER_TICK = 0.15; // at peak traffic and 1x speed
const CHECKOUTS_PER_TICK = 5;   // most check-outs per tick at 1x speed
const PEAK_FILL = 0.75;         // gyms fill to 75% of capacity at peak, then stop admitting

// Traffic level by time of day, 0-1 (data spec §4.1). Overnight stays slightly above
// zero ("minimal overnight") so a running simulator still shows some activity.
function trafficLevel(date) {
  const h = date.getHours() + date.getMinutes() / 60;
  if (h < 5.5) return 0.05;
  if (h < 7) return 0.6;
  if (h < 10) return 1.0;  // morning rush
  if (h < 12) return 0.4;
  if (h < 14) return 0.3;
  if (h < 17) return 0.2;
  if (h < 21) return 0.9;  // evening rush
  if (h < 22.5) return 0.35;
  return 0.05;
}

// Rounds an expected count up or down at random, so 1.3 gives 1 or 2 with matching odds.
const randomCount = (expected, rand) => Math.floor(expected + rand());

// Picks one item with probability proportional to weight(item); null if all weights are 0.
function pickWeighted(items, weight, rand) {
  const total = items.reduce((sum, item) => sum + weight(item), 0);
  if (total <= 0) return null;
  let roll = rand() * total;
  for (const item of items) {
    roll -= weight(item);
    if (roll < 0) return item;
  }
  return items[items.length - 1];
}

// Decides one tick: which gyms get check-ins and payments, and how many check-outs.
// Check-ins go to gyms below their target occupancy for this hour (capacity x 75% x
// traffic level), so busy gyms stop admitting and drain back down.
// first = true forces at least one check-in, so starting the simulator shows activity at once.
function planTick({ now, speed, gyms, occupancy, first = false, rand = Math.random }) {
  const level = trafficLevel(now);
  const room = {};
  for (const gym of gyms) {
    const target = Math.ceil(gym.capacity * PEAK_FILL * level);
    room[gym.id] = Math.max(0, target - (occupancy[gym.id] || 0));
  }

  const checkinGymIds = [];
  let wanted = randomCount(CHECKINS_PER_TICK * level * speed, rand);
  if (first) wanted = Math.max(wanted, 1);
  for (let i = 0; i < wanted; i += 1) {
    let gym = pickWeighted(gyms, (g) => room[g.id], rand);
    // First tick only: if every gym is at target, use any gym that is not full
    if (!gym && first && i === 0) {
      gym = pickWeighted(gyms, (g) => g.capacity - (occupancy[g.id] || 0), rand);
    }
    if (!gym) break;
    checkinGymIds.push(gym.id);
    room[gym.id] = Math.max(0, room[gym.id] - 1);
  }

  const paymentGymIds = [];
  const payments = randomCount(PAYMENTS_PER_TICK * level * speed, rand);
  for (let i = 0; i < payments; i += 1) {
    paymentGymIds.push(pickWeighted(gyms, (g) => g.capacity, rand).id);
  }

  return { checkinGymIds, paymentGymIds, checkoutLimit: CHECKOUTS_PER_TICK * speed };
}

// --- Database writes (one statement each, however many events) ------------------

// Open check-ins per gym (partial index idx_checkins_live_occupancy).
async function loadOccupancy() {
  const { rows } = await pool.query(
    'SELECT gym_id, COUNT(*)::int AS n FROM checkins WHERE checked_out IS NULL GROUP BY gym_id',
  );
  return Object.fromEntries(rows.map((r) => [r.gym_id, r.n]));
}

// Today's revenue per gym, for the gyms given.
async function loadTodayRevenue(gymIds) {
  if (!gymIds.length) return {};
  const { rows } = await pool.query(
    `SELECT gym_id, SUM(amount)::float8 AS total FROM payments
      WHERE gym_id = ANY($1::uuid[]) AND paid_at >= CURRENT_DATE
      GROUP BY gym_id`,
    [gymIds],
  );
  return Object.fromEntries(rows.map((r) => [r.gym_id, r.total]));
}

// Checks in one random active member (not already inside) per gym slot,
// and keeps members.last_checkin_at equal to the new check-in.
async function checkIn(gymIds) {
  if (!gymIds.length) return [];
  const { rows } = await pool.query(
    `WITH picked AS (
       SELECT DISTINCT ON (m.id) m.id, m.gym_id, m.name
         FROM unnest($1::uuid[]) AS slot(gym_id)
         CROSS JOIN LATERAL (
           SELECT id, gym_id, name FROM members mm
            WHERE mm.gym_id = slot.gym_id AND mm.status = 'active'
              AND NOT EXISTS (SELECT 1 FROM checkins c
                               WHERE c.member_id = mm.id AND c.checked_out IS NULL)
            ORDER BY random() LIMIT 1
         ) m
     ),
     added AS (
       INSERT INTO checkins (member_id, gym_id)
       SELECT id, gym_id FROM picked
       RETURNING member_id, gym_id, checked_in
     ),
     touched AS (
       UPDATE members m SET last_checkin_at = a.checked_in
         FROM added a WHERE m.id = a.member_id
     )
     SELECT a.gym_id, a.checked_in AS timestamp, p.name AS member_name
       FROM added a JOIN picked p ON p.id = a.member_id`,
    [gymIds],
  );
  return rows;
}

// Checks out members whose session is over. Each visit lasts 45-90 minutes,
// derived from its id so it stays the same between ticks. Oldest first.
async function checkOut(limit) {
  const { rows } = await pool.query(
    `WITH due AS (
       SELECT id FROM checkins
        WHERE checked_out IS NULL
          AND checked_in < NOW() - make_interval(mins => 45 + (id % 46)::int)
        ORDER BY checked_in
        LIMIT $1
     ),
     closed AS (
       UPDATE checkins c SET checked_out = NOW()
         FROM due WHERE c.id = due.id
       RETURNING c.gym_id, c.member_id, c.checked_out
     )
     SELECT c.gym_id, c.checked_out AS timestamp, m.name AS member_name
       FROM closed c JOIN members m ON m.id = c.member_id`,
    [limit],
  );
  return rows;
}

// Records a plan renewal by one random active member per gym slot, at the plan's
// price, and extends their plan. Marked 'simulator' in notes.
async function recordPayments(gymIds) {
  if (!gymIds.length) return [];
  const { rows } = await pool.query(
    `WITH picked AS (
       SELECT DISTINCT ON (m.id) m.id, m.gym_id, m.name, m.plan_type
         FROM unnest($1::uuid[]) AS slot(gym_id)
         CROSS JOIN LATERAL (
           SELECT id, gym_id, name, plan_type FROM members mm
            WHERE mm.gym_id = slot.gym_id AND mm.status = 'active'
            ORDER BY random() LIMIT 1
         ) m
     ),
     paid AS (
       INSERT INTO payments (member_id, gym_id, amount, plan_type, payment_type, notes)
       SELECT id, gym_id, ($2::jsonb ->> plan_type)::numeric, plan_type, 'renewal', 'simulator'
         FROM picked
       RETURNING member_id, gym_id, amount::float8, plan_type, paid_at
     ),
     extended AS (
       UPDATE members m
          SET plan_expires_at = GREATEST(m.plan_expires_at, p.paid_at)
                              + make_interval(days => ($3::jsonb ->> m.plan_type)::int),
              member_type = 'renewal'
         FROM paid p WHERE m.id = p.member_id
     )
     SELECT p.gym_id, p.amount, p.plan_type, p.paid_at AS timestamp, k.name AS member_name
       FROM paid p JOIN picked k ON k.id = p.member_id`,
    [gymIds, JSON.stringify(PLAN_PRICES), JSON.stringify(PLAN_DAYS)],
  );
  return rows;
}

// --- Tick ------------------------------------------------------------------------

// Runs one tick: plans it, writes it, and broadcasts every event with fresh totals.
async function runTick({ speed, gyms, first = false, now = new Date() }) {
  const occupancy = await loadOccupancy();
  const plan = planTick({ now, speed, gyms, occupancy, first });

  // Check-outs first, so their places are free for this tick's check-ins.
  const checkouts = await checkOut(plan.checkoutLimit);
  const [checkins, payments] = await Promise.all([
    checkIn(plan.checkinGymIds),
    recordPayments(plan.paymentGymIds),
  ]);

  const [after, revenue] = await Promise.all([
    loadOccupancy(),
    loadTodayRevenue([...new Set(payments.map((p) => p.gym_id))]),
  ]);
  const capacity = Object.fromEntries(gyms.map((g) => [g.id, g.capacity]));
  const live = (gymId) => ({
    current_occupancy: after[gymId] || 0,
    capacity_pct: Math.round(((after[gymId] || 0) / capacity[gymId]) * 1000) / 10,
  });

  for (const e of checkouts) broadcast('CHECKOUT_EVENT', { ...e, ...live(e.gym_id) });
  for (const e of checkins) broadcast('CHECKIN_EVENT', { ...e, ...live(e.gym_id) });
  for (const e of payments) broadcast('PAYMENT_EVENT', { ...e, today_total: revenue[e.gym_id] || 0 });

  return { checkins: checkins.length, checkouts: checkouts.length, payments: payments.length };
}

// Gyms the simulator can use: active ones, with capacity for weighting.
async function loadGyms() {
  const { rows } = await pool.query("SELECT id, capacity FROM gyms WHERE status = 'active'");
  return rows;
}

// Reset to baseline (assignment §6.1): closes every open check-in. History is kept.
async function resetLiveData() {
  const { rowCount } = await pool.query(
    'UPDATE checkins SET checked_out = NOW() WHERE checked_out IS NULL',
  );
  return rowCount;
}

module.exports = { trafficLevel, pickWeighted, planTick, runTick, loadGyms, resetLiveData };
