-- 002: Indexes. Each one names the query it serves.

-- members ---------------------------------------------------------------

-- Q3 churn risk. Partial index: holds only active members, so it stays small
-- and lets "last_checkin_at < now() - 45 days" run as a range scan.
CREATE INDEX idx_members_churn_risk
  ON members (last_checkin_at)
  WHERE status = 'active';

-- Member lists for one gym.
CREATE INDEX idx_members_gym_id ON members (gym_id);

-- checkins --------------------------------------------------------------

-- Time-range scans over history (heatmap view refresh, seed checks).
-- BRIN stores only min/max per block range, so it is tiny on an append-only table
-- where checked_in rises with physical row order.
CREATE INDEX idx_checkins_time_brin ON checkins USING BRIN (checked_in);

-- Q1 live occupancy, the most frequent query. Partial index: holds only open visits
-- (a few hundred rows), not the 270k+ finished ones.
CREATE INDEX idx_checkins_live_occupancy
  ON checkins (gym_id, checked_out)
  WHERE checked_out IS NULL;

-- One member's check-in history.
CREATE INDEX idx_checkins_member ON checkins (member_id, checked_in DESC);

-- Latest check-ins for one gym: the zero_checkins anomaly ("any check-in in the
-- last 2 hours?") and the recent events in /api/gyms/:id/live. BRIN cannot filter
-- by gym, so this needs a B-tree.
CREATE INDEX idx_checkins_gym_time ON checkins (gym_id, checked_in DESC);

-- payments --------------------------------------------------------------

-- Q2 today's revenue for one gym, and the revenue_drop anomaly.
-- INCLUDE (amount) makes it an index-only scan: SUM never reads the table.
CREATE INDEX idx_payments_gym_date
  ON payments (gym_id, paid_at DESC)
  INCLUDE (amount);

-- Q5 cross-gym revenue over the last 30 days (about 1/3 of all rows).
-- A plain (paid_at) index would still read the table for gym_id and amount,
-- so the planner would pick a Seq Scan. The covering columns make it index-only.
CREATE INDEX idx_payments_date
  ON payments (paid_at DESC)
  INCLUDE (gym_id, amount);

-- anomalies -------------------------------------------------------------

-- Active anomalies for one gym. Partial: resolved rows pile up, active ones stay few.
CREATE INDEX idx_anomalies_active
  ON anomalies (gym_id, detected_at DESC)
  WHERE resolved = FALSE;

-- Q6 active anomalies across all gyms, newest first: rows come out of the index
-- already ordered by detected_at, so no sort is needed.
CREATE INDEX idx_anomalies_active_recent
  ON anomalies (detected_at DESC)
  WHERE resolved = FALSE;

-- At most one open anomaly per gym and type, so the detector, which runs every
-- 30 seconds, cannot raise duplicates.
CREATE UNIQUE INDEX uq_anomalies_one_open_per_type
  ON anomalies (gym_id, type)
  WHERE resolved = FALSE;
