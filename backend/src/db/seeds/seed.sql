-- Seed data, built to match "WTF LivePulse — Data Specification v1.0".
-- Section numbers in the comments (§) refer to that document.
--
-- Run by seed.js when the gyms table is empty. It runs in one transaction, so
-- NOW() and CURRENT_DATE are the same instant ("seed execution time") throughout.
-- All work is set-based (generate_series, INSERT ... SELECT); nothing is inserted
-- row by row (§7.3). Progress is reported with RAISE NOTICE, which seed.js prints.
-- Objects in pg_temp exist only for this connection and disappear with it.
--
-- Where the spec contradicts itself, the validation checklist (§8) and the
-- revenue ranges (§5.3) win, since those are what reviewers run:
--   * §4.4 asks for 15-35 open check-ins per gym, but with Bandra at 275+ (§6.2)
--     that exceeds V5's maximum of 350. Other gyms get fewer open check-ins.
--   * §5.3's revenue ranges mean only about 12% of members can have paid in the
--     last 30 days, so join dates within the 90 days lean towards older dates.
--   * Annual renewals cannot have joined 91-180 days ago, or their second payment
--     (joined_at + 365 days) would be in the future (§5.2). They joined about a year ago.

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM gyms) THEN
    RAISE EXCEPTION 'Database is already seeded (gyms is not empty). Seed not run again.';
  END IF;
END $$;

-- Helpers -------------------------------------------------------------------

-- §5.1 plan prices and durations.
CREATE FUNCTION pg_temp.plan_price(plan TEXT) RETURNS NUMERIC AS $$
  SELECT CASE plan WHEN 'monthly' THEN 1499 WHEN 'quarterly' THEN 3999 ELSE 11999 END::NUMERIC
$$ LANGUAGE sql IMMUTABLE;

CREATE FUNCTION pg_temp.plan_days(plan TEXT) RETURNS INT AS $$
  SELECT CASE plan WHEN 'monthly' THEN 30 WHEN 'quarterly' THEN 90 ELSE 365 END
$$ LANGUAGE sql IMMUTABLE;

-- Picks one element using a random number already drawn in [0, 1).
CREATE FUNCTION pg_temp.pick(items TEXT[], roll FLOAT) RETURNS TEXT AS $$
  SELECT items[1 + floor(roll * array_length(items, 1))::INT]
$$ LANGUAGE sql IMMUTABLE;

-- Tunable numbers -------------------------------------------------------------

CREATE TEMP TABLE settings AS SELECT
  0.122::NUMERIC   AS paid_last_30d_share, -- share of plan holders whose latest payment is in the last 30 days (§5.3)
  0.05::NUMERIC    AS high_risk_share,     -- of each gym's active members, last check-in 46-59 days ago (§3.3)
  0.03::NUMERIC    AS critical_risk_share, -- of each gym's active members, last check-in 61-88 days ago (§3.3)
  6                AS join_skew,           -- higher = joins lean towards the start of the 90 days (more check-in history)
  270000           AS checkin_target;      -- §4 target volume

-- 1. Gyms (§2) ------------------------------------------------------------------
-- Also holds each gym's member distribution (§3.1) and its open check-ins at seed time.

CREATE TEMP TABLE gym_spec (
  gym_no INT, locality TEXT, city TEXT, capacity INT, opens_at TIME, closes_at TIME,
  member_count INT, monthly INT, quarterly INT, annual INT, active_pct NUMERIC,
  open_checkins INT
);
INSERT INTO gym_spec VALUES
  ( 1, 'Lajpat Nagar',    'New Delhi', 220, '05:30', '22:30', 650, 325, 195, 130, 88,   6),
  ( 2, 'Connaught Place', 'New Delhi', 180, '06:00', '22:00', 550, 220, 220, 110, 85,   5),
  ( 3, 'Bandra West',     'Mumbai',    300, '05:00', '23:00', 750, 300, 300, 150, 90, 280), -- §6.2 capacity breach: 93%
  ( 4, 'Powai',           'Mumbai',    250, '05:30', '22:30', 600, 240, 240, 120, 87,  10),
  ( 5, 'Indiranagar',     'Bengaluru', 200, '05:30', '22:00', 550, 220, 220, 110, 89,   6),
  ( 6, 'Koramangala',     'Bengaluru', 180, '06:00', '22:00', 500, 200, 200, 100, 86,   5),
  ( 7, 'Banjara Hills',   'Hyderabad', 160, '06:00', '22:00', 450, 225, 135,  90, 84,   5),
  ( 8, 'Sector 18 Noida', 'Noida',     140, '06:00', '21:30', 400, 240, 100,  60, 82,   4),
  ( 9, 'Salt Lake',       'Kolkata',   120, '06:00', '21:00', 300, 180,  90,  30, 80,   3), -- §6.3 revenue drop
  (10, 'Velachery',       'Chennai',   110, '06:00', '21:00', 250, 150,  75,  25, 78,   0); -- §6.1 zero check-ins

-- IDs come from the column default, gen_random_uuid(). All gyms are 'active'.
INSERT INTO gyms (name, city, address, capacity, status, opens_at, closes_at)
SELECT 'WTF Gyms — ' || locality, city, locality || ', ' || city, capacity, 'active', opens_at, closes_at
FROM gym_spec
ORDER BY gym_no;

-- Gym UUIDs, kept for the rest of the seed.
CREATE TEMP TABLE gym_ids AS
SELECT s.*, g.id AS gym_id
FROM gym_spec s
JOIN gyms g ON g.name = 'WTF Gyms — ' || s.locality;

DO $$ BEGIN RAISE NOTICE '[seed] Seeding 10 gyms... done'; END $$;

-- 2. Members (§3) -------------------------------------------------------------------
-- Every count in §3.1 is reached exactly: members are shuffled within their gym and
-- given plan, type and status by position, not by a coin flip per row.
-- All random numbers are drawn once here, so later steps can reuse them safely.

CREATE TEMP TABLE draws AS
SELECT
  gen_random_uuid() AS member_id,
  g.gym_no, g.gym_id,
  row_number() OVER () AS member_no, -- makes emails unique
  random() AS r_plan, random() AS r_type, random() AS r_status, random() AS r_segment,
  random() AS r_paid, random() AS r_special, random() AS r_open,
  random() AS r_day, random() AS r_time, random() AS r_join, random() AS r_cutoff,
  random() AS r_first, random() AS r_last, random() AS r_phone, random() AS r_phone_start,
  random() AS r_visit_minute, random() AS r_visit_stay, random() AS r_open_minute
FROM gym_ids g
CROSS JOIN generate_series(1, g.member_count);

-- Plan type: exact monthly/quarterly/annual counts per gym (§3.1).
CREATE TEMP TABLE step_plan AS
SELECT d.*,
  CASE
    WHEN row_number() OVER w <= g.monthly               THEN 'monthly'
    WHEN row_number() OVER w <= g.monthly + g.quarterly THEN 'quarterly'
    ELSE 'annual'
  END AS plan_type
FROM draws d JOIN gym_spec g USING (gym_no)
WINDOW w AS (PARTITION BY d.gym_no ORDER BY d.r_plan);

-- Member type: exactly 20% renewals in every gym and plan (§3.2), so 1,000 in all.
-- Status: active count from the Active % column; the rest split 2:1 into
-- inactive and frozen (the spec's 8% : 4%).
CREATE TEMP TABLE step_status AS
SELECT p.*,
  CASE WHEN row_number() OVER by_plan <= count(*) OVER (PARTITION BY p.gym_no, p.plan_type) / 5
       THEN 'renewal' ELSE 'new' END AS member_type,
  CASE
    WHEN row_number() OVER by_status <= round(g.member_count * g.active_pct / 100) THEN 'active'
    WHEN row_number() OVER by_status <= round(g.member_count * g.active_pct / 100)
         + round((g.member_count - round(g.member_count * g.active_pct / 100)) * 2 / 3.0) THEN 'inactive'
    ELSE 'frozen'
  END AS status
FROM step_plan p JOIN gym_spec g USING (gym_no)
WINDOW by_plan   AS (PARTITION BY p.gym_no, p.plan_type ORDER BY p.r_type),
       by_status AS (PARTITION BY p.gym_no ORDER BY p.r_status);

-- Churn segment for active members (§3.3): 5% high risk, 3% critical in each gym.
CREATE TEMP TABLE step_segment AS
SELECT s.*,
  CASE
    WHEN s.status = 'inactive' THEN 'inactive'
    WHEN s.status = 'frozen'   THEN 'frozen'
    WHEN row_number() OVER w <= round(a.active_count * st.high_risk_share) THEN 'high'
    WHEN row_number() OVER w <= round(a.active_count * st.high_risk_share)
                              + round(a.active_count * st.critical_risk_share) THEN 'critical'
    ELSE 'healthy'
  END AS segment
FROM step_status s
JOIN (SELECT gym_no, count(*) AS active_count FROM step_status WHERE status = 'active' GROUP BY gym_no) a USING (gym_no)
CROSS JOIN settings st
WINDOW w AS (PARTITION BY s.gym_no, s.status ORDER BY s.r_segment);

-- Paid in the last 30 days (§5.3): in every gym and plan, exactly
-- round(12.2% x plan holders) healthy active members made their latest payment
-- in the last 30 days. Monthly renewals are left out: their second payment is
-- 61-150 days ago (§5.2), so only new monthly members count.
-- This makes each gym's 30-day revenue a fixed number inside its §5.3 range.
CREATE TEMP TABLE step_paid AS
SELECT s.*,
  (s.eligible AND row_number() OVER w <= round(st.paid_last_30d_share * CASE s.plan_type
       WHEN 'monthly'   THEN g.monthly * 0.8
       WHEN 'quarterly' THEN g.quarterly
       ELSE g.annual END)) AS paid_last_30d
FROM (
  SELECT *, (segment = 'healthy' AND (plan_type <> 'monthly' OR member_type = 'new')) AS eligible
  FROM step_segment
) s
JOIN gym_spec g USING (gym_no)
CROSS JOIN settings st
WINDOW w AS (PARTITION BY s.gym_no, s.plan_type, s.eligible ORDER BY s.r_paid);

-- Payment scenarios on today and on the same weekday last week (§6.3).
-- Salt Lake: 10 payments last week (6 monthly + 4 quarterly = ₹24,990) and one
--   ₹1,499 payment today, a 94% drop.
-- Every other gym: K monthly joiners last week and K+1 today, at matching times
--   of day, so today never falls below last week and no revenue_drop fires there.
--   No other payment is placed on either day.
CREATE TEMP TABLE step_special AS
SELECT p.*,
  CASE
    WHEN NOT p.paid_last_30d THEN NULL
    WHEN p.gym_no = 9 AND p.plan_type = 'monthly'   AND rank_in_plan <= 6 THEN 'last_week'
    WHEN p.gym_no = 9 AND p.plan_type = 'monthly'   AND rank_in_plan  = 7 THEN 'today'
    WHEN p.gym_no = 9 AND p.plan_type = 'quarterly' AND rank_in_plan <= 4 THEN 'last_week'
    WHEN p.gym_no = 9 THEN NULL
    WHEN p.plan_type = 'monthly' AND rank_in_plan <= pairs              THEN 'last_week'
    WHEN p.plan_type = 'monthly' AND rank_in_plan <= 2 * pairs + 1      THEN 'today'
  END AS special,
  -- Slot shared by a last-week joiner and today's joiner, so their times of day match.
  CASE
    WHEN p.gym_no = 9 AND p.plan_type = 'quarterly' THEN 10 + rank_in_plan
    WHEN p.gym_no = 9                               THEN rank_in_plan
    WHEN rank_in_plan <= pairs                      THEN rank_in_plan
    ELSE rank_in_plan - pairs
  END AS time_slot
FROM (
  SELECT sp.*,
    row_number() OVER (PARTITION BY sp.gym_no, sp.plan_type, sp.paid_last_30d ORDER BY sp.r_special) AS rank_in_plan,
    GREATEST(1, round(count(*) FILTER (WHERE sp.paid_last_30d) OVER (PARTITION BY sp.gym_no) / 30.0))::INT AS pairs
  FROM step_paid sp
) p;

-- One random time per slot, between the gym's opening time and 3 hours ago, so
-- today's joiners have time for a finished first visit (and Velachery's still ends
-- more than 2h10m ago). Early in the day, when that window does not exist yet,
-- the slot falls between midnight and now and the joiner has no visit yet.
CREATE TEMP TABLE time_slots AS
SELECT g.gym_no, slot,
  w.window_start + random() * (w.window_end - w.window_start) AS today_time
FROM gym_spec g
CROSS JOIN generate_series(1, 20) AS slot
CROSS JOIN LATERAL (
  SELECT
    CASE WHEN NOW() - INTERVAL '3 hours' > (CURRENT_DATE + g.opens_at)::TIMESTAMPTZ
         THEN (CURRENT_DATE + g.opens_at)::TIMESTAMPTZ ELSE CURRENT_DATE::TIMESTAMPTZ END AS window_start,
    CASE WHEN NOW() - INTERVAL '3 hours' > CURRENT_DATE::TIMESTAMPTZ
         THEN NOW() - INTERVAL '3 hours' ELSE NOW() END AS window_end
) w;

-- Dates (§3.2, §5.2).
--   latest_paid_at: the member's latest payment, joined_at for new members.
--   cutoff_days:    the day of the member's last check-in, in days ago, for
--                   everyone outside the healthy group (§3.3, §4.3).
CREATE TEMP TABLE step_cutoff AS
SELECT s.*,
  CASE s.segment
    WHEN 'high'     THEN 46 + floor(s.r_cutoff * 14)::INT -- 46-59 days ago: "45 to 60"
    WHEN 'critical' THEN 61 + floor(s.r_cutoff * 28)::INT -- 61-88 days ago: "more than 60"
    WHEN 'inactive' THEN 46 + floor(s.r_cutoff * 44)::INT -- 46-89 days ago: "45-60+"
    WHEN 'frozen'   THEN 14 + floor(s.r_cutoff * 27)::INT -- 14-40 days ago: froze recently
  END AS cutoff_days,
  -- Time of day for joining/paying: while the gym is open, at least an hour before closing.
  g.opens_at + s.r_time * ((g.closes_at - INTERVAL '1 hour') - g.opens_at) AS pay_time,
  -- Days ago of the latest payment for members who paid in the last 30 days:
  -- 1-29, leaving out today and the same day last week (used only by the scenarios above).
  (ARRAY[1,2,3,4,5,6,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29])
    [1 + floor(s.r_day * 28)::INT] AS paid_days_ago
FROM step_special s JOIN gym_spec g USING (gym_no);

CREATE TEMP TABLE roster AS
SELECT c.*,
  c.latest_paid_at - CASE WHEN c.member_type = 'renewal'
                          THEN make_interval(days => pg_temp.plan_days(c.plan_type))
                          ELSE INTERVAL '0' END AS joined_at,
  c.latest_paid_at + make_interval(days => pg_temp.plan_days(c.plan_type)) AS plan_expires_at
FROM (
  SELECT s.*,
    CASE
      -- Scenario payments at their slot's time
      WHEN s.special = 'today'     THEN t.today_time
      WHEN s.special = 'last_week' THEN t.today_time - INTERVAL '7 days'
      -- Paid in the last 30 days: 1-29 days ago
      WHEN s.paid_last_30d THEN (CURRENT_DATE - s.paid_days_ago) + s.pay_time
      -- Monthly renewals joined 91-180 days ago and renewed 30 days later
      WHEN s.member_type = 'renewal' AND s.plan_type = 'monthly'
        THEN (CURRENT_DATE - (91 + floor(s.r_join * 90)::INT)) + s.pay_time + INTERVAL '30 days'
      -- Other renewals: second payment 31-89 days ago, so joined 121-179 days
      -- (quarterly) or 396-454 days (annual) ago
      WHEN s.member_type = 'renewal'
        THEN (CURRENT_DATE - (31 + floor(s.r_join * 59)::INT)) + s.pay_time
      -- Inactive new members joined 91-180 days ago (§3.2)
      WHEN s.segment = 'inactive'
        THEN (CURRENT_DATE - (91 + floor(s.r_join * 90)::INT)) + s.pay_time
      -- Everyone else joined 31-89 days ago, before their last check-in. Most
      -- joined early in the 90 days, so there are enough member-days for ~270,000
      -- check-ins without anyone visiting more than once a day.
      ELSE (CURRENT_DATE - LEAST(89, lo + floor((90 - lo) * (1 - power(s.r_join, st.join_skew)))::INT)) + s.pay_time
    END AS latest_paid_at
  FROM (SELECT *, GREATEST(31, COALESCE(cutoff_days, 0) + 1) AS lo FROM step_cutoff) s
  CROSS JOIN settings st
  LEFT JOIN time_slots t ON t.gym_no = s.gym_no AND t.slot = s.time_slot
) c;

-- Names: Indian first and last names, combined at random (§3.2).
INSERT INTO members (id, gym_id, name, email, phone, plan_type, member_type, status,
                     joined_at, plan_expires_at)
SELECT
  member_id, gym_id,
  first_name || ' ' || last_name,
  lower(first_name || '.' || last_name) || member_no || '@gmail.com',
  -- 10 digits starting with 7, 8 or 9
  (7 + floor(r_phone_start * 3)::INT)::TEXT || lpad(floor(r_phone * 1e9)::BIGINT::TEXT, 9, '0'),
  plan_type, member_type, status, joined_at, plan_expires_at
FROM (
  SELECT r.*,
    pg_temp.pick(ARRAY[
      'Aarav','Vivaan','Aditya','Arjun','Rohan','Karan','Ishaan','Rahul','Vikram','Siddharth',
      'Kabir','Ankit','Amit','Nikhil','Varun','Harsh','Manish','Saurabh','Gaurav','Deepak',
      'Abhishek','Yash','Pranav','Akash','Tushar','Kunal','Mohit','Rajat','Suresh','Vijay',
      'Ananya','Diya','Priya','Sneha','Kavya','Isha','Meera','Riya','Pooja','Neha',
      'Aditi','Tanvi','Sanya','Shreya','Nisha','Divya','Anjali','Swati','Kriti','Simran',
      'Aishwarya','Lakshmi','Deepika','Ritika','Payal','Megha','Tanya','Nandini','Pallavi','Sakshi'], r_first) AS first_name,
    pg_temp.pick(ARRAY[
      'Sharma','Verma','Gupta','Singh','Kumar','Mehta','Patel','Reddy','Iyer','Nair',
      'Rao','Joshi','Kapoor','Malhotra','Chopra','Bose','Das','Khan','Agarwal','Bansal',
      'Mishra','Pandey','Chauhan','Yadav','Saxena','Srivastava','Tiwari','Menon','Pillai','Shetty',
      'Kulkarni','Deshpande','Jain','Arora','Bhatia','Sethi','Ghosh','Banerjee','Mukherjee','Chatterjee',
      'Naidu','Krishnan','Subramanian','Gill','Dutta','Sinha','Thakur','Rathore','Khanna','Goyal'], r_last) AS last_name
  FROM roster r
) named
ORDER BY joined_at;

DO $$ BEGIN RAISE NOTICE '[seed] Seeding 5000 members... done'; END $$;

-- 3. Payments (§5) ---------------------------------------------------------------
-- New members: one payment at joined_at. Renewals: the original payment at
-- joined_at plus the renewal at joined_at + plan duration. All in the past.

INSERT INTO payments (member_id, gym_id, amount, plan_type, payment_type, paid_at)
SELECT member_id, gym_id, pg_temp.plan_price(plan_type), plan_type, payment_type, paid_at
FROM (
  SELECT member_id, gym_id, plan_type, 'new' AS payment_type, joined_at AS paid_at FROM roster
  UNION ALL
  SELECT member_id, gym_id, plan_type, 'renewal', latest_paid_at FROM roster WHERE member_type = 'renewal'
) p
ORDER BY paid_at;

DO $$ BEGIN RAISE NOTICE '[seed] Seeding payments (5000 new + 1000 renewal)... done'; END $$;

-- 4. Check-ins (§4) ------------------------------------------------------------------

-- §4.1 traffic multipliers by time of day. Each gym's own opening hours clip the
-- blocks: Early Morning starts at opening (05:00 for Bandra West) and Late Evening
-- ends at closing (none for gyms closing at 21:00). Outside those hours: zero.
CREATE TEMP TABLE hour_blocks (block TEXT, starts TIME, ends TIME, multiplier NUMERIC);
INSERT INTO hour_blocks VALUES
  ('early_morning', '00:00', '07:00', 0.60),
  ('morning_rush',  '07:00', '10:00', 1.00),
  ('mid_morning',   '10:00', '12:00', 0.40),
  ('lunch',         '12:00', '14:00', 0.30),
  ('afternoon',     '14:00', '17:00', 0.20),
  ('evening_rush',  '17:00', '21:00', 0.90),
  ('late_evening',  '21:00', '24:00', 0.35);

-- A block's chance = multiplier x its length in minutes, as a share of the day,
-- turned into ranges between 0 and 1 for picking with a random number.
CREATE TEMP TABLE gym_blocks AS
SELECT gym_no, starts, ends,
  (SUM(weight) OVER w - weight) / SUM(weight) OVER (PARTITION BY gym_no) AS range_start,
  SUM(weight) OVER w           / SUM(weight) OVER (PARTITION BY gym_no) AS range_end
FROM (
  SELECT g.gym_no,
    GREATEST(b.starts, g.opens_at) AS starts,
    LEAST(b.ends, g.closes_at)     AS ends,
    b.multiplier * EXTRACT(EPOCH FROM LEAST(b.ends, g.closes_at) - GREATEST(b.starts, g.opens_at)) / 60 AS weight
  FROM gym_spec g CROSS JOIN hour_blocks b
  WHERE LEAST(b.ends, g.closes_at) > GREATEST(b.starts, g.opens_at)
) clipped
WINDOW w AS (PARTITION BY gym_no ORDER BY starts);

-- §4.2 day-of-week multipliers (ISO: 1 = Monday).
CREATE TEMP TABLE weekday_multipliers (iso_dow INT, multiplier NUMERIC);
INSERT INTO weekday_multipliers VALUES (1, 1.00), (2, 0.95), (3, 0.90), (4, 0.95), (5, 0.85), (6, 0.70), (7, 0.45);

-- Which days each member can visit, within the 90 days of history:
--   * from the day after joining (the joining day has its own first visit, below)
--   * until today for healthy members, or until the day before their last check-in
--     for everyone else (that last check-in is added below, on exactly that day)
-- Today's joiners only have their first visit.
CREATE TEMP TABLE visit_days AS
SELECT r.member_id, r.gym_no, d::DATE AS day, w.multiplier
FROM roster r
CROSS JOIN LATERAL generate_series(
  GREATEST(CURRENT_DATE - 89, r.joined_at::DATE + 1),
  CASE WHEN r.cutoff_days IS NULL THEN CURRENT_DATE ELSE CURRENT_DATE - r.cutoff_days - 1 END,
  INTERVAL '1 day') AS d
JOIN weekday_multipliers w ON w.iso_dow = EXTRACT(ISODOW FROM d)
WHERE r.special IS DISTINCT FROM 'today';

-- Each member visits on a day with chance = base rate x that weekday's multiplier.
-- The base rate is chosen so the total lands on the §4 target of ~270,000.
CREATE TEMP TABLE visit_rate AS
SELECT (st.checkin_target
        - (SELECT count(*) FROM roster WHERE joined_at >= (CURRENT_DATE - 89)::TIMESTAMPTZ)
        - (SELECT count(*) FROM roster WHERE cutoff_days IS NOT NULL)
        - (SELECT SUM(open_checkins) FROM gym_spec)
       ) / (SELECT SUM(multiplier) FROM visit_days) AS base_rate
FROM settings st;

DO $$
DECLARE rate NUMERIC := (SELECT base_rate FROM visit_rate);
BEGIN
  IF rate > 1 THEN
    RAISE WARNING '[seed] Visit rate % is above 1: fewer check-ins than the target.', round(rate, 3);
  END IF;
END $$;

-- Visits as (member, day, random numbers); timestamps are worked out below.
CREATE TEMP TABLE visit_rolls AS
-- Ordinary visits
SELECT v.member_id, v.gym_no, v.day, random() AS r_block, random() AS r_minute, random() AS r_stay
FROM visit_days v, visit_rate
WHERE random() < visit_rate.base_rate * v.multiplier
UNION ALL
-- Last check-in of churn-risk, inactive and frozen members, on their cutoff day
SELECT member_id, gym_no, CURRENT_DATE - cutoff_days, r_cutoff, r_visit_minute, r_visit_stay
FROM roster
WHERE cutoff_days IS NOT NULL;

-- §4.3: every visit lasts 45-90 minutes and is checked out, except the open
-- check-ins added afterwards. So no visit may end after now.
CREATE TEMP TABLE visits AS
SELECT member_id, gym_no, checked_in, checked_in + stay AS checked_out
FROM (
  -- Visits at a time picked with the §4.1 weights
  SELECT v.member_id, v.gym_no,
    (v.day + b.starts + v.r_minute * (b.ends - b.starts))::TIMESTAMPTZ AS checked_in,
    make_interval(secs => (45 + v.r_stay * 45) * 60) AS stay
  FROM visit_rolls v
  JOIN gym_blocks b ON b.gym_no = v.gym_no AND v.r_block >= b.range_start AND v.r_block < b.range_end
  UNION ALL
  -- First visit on the joining day, 5-30 minutes after paying
  SELECT member_id, gym_no,
    joined_at + make_interval(secs => (5 + r_visit_minute * 25) * 60),
    make_interval(secs => (45 + r_visit_stay * 45) * 60)
  FROM roster
  WHERE joined_at >= (CURRENT_DATE - 89)::TIMESTAMPTZ
) all_visits
WHERE checked_in + stay < NOW()
  -- §6.1 Velachery: latest check-in at least 2h10m before seed time (2h15m for margin)
  AND (gym_no <> 10 OR checked_in < NOW() - INTERVAL '2 hours 15 minutes');

-- §4.4 / §6.2: members inside the gym right now, checked in within the last 90
-- minutes and not yet checked out. Chosen from healthy active members who joined
-- before today.
CREATE TEMP TABLE open_visits AS
SELECT member_id, gym_no, NOW() - make_interval(secs => (1 + r_open_minute * 84) * 60) AS checked_in
FROM (
  SELECT r.*, row_number() OVER (PARTITION BY r.gym_no ORDER BY r.r_open) AS open_rank, g.open_checkins
  FROM roster r JOIN gym_spec g USING (gym_no)
  WHERE r.segment = 'healthy' AND r.special IS DISTINCT FROM 'today'
) candidates
WHERE open_rank <= open_checkins;

-- Someone inside the gym now cannot also have a visit that ends after they walked in.
DELETE FROM visits v
USING open_visits o
WHERE v.member_id = o.member_id AND v.checked_out > o.checked_in;

-- Rows go in time order, so the table's physical order follows checked_in,
-- which keeps the BRIN index effective. Open check-ins are the newest, so they go last.
INSERT INTO checkins (member_id, gym_id, checked_in, checked_out)
SELECT v.member_id, g.gym_id, v.checked_in, v.checked_out
FROM visits v JOIN gym_ids g USING (gym_no)
ORDER BY v.checked_in;

INSERT INTO checkins (member_id, gym_id, checked_in, checked_out)
SELECT o.member_id, g.gym_id, o.checked_in, NULL
FROM open_visits o JOIN gym_ids g USING (gym_no)
ORDER BY o.checked_in;

-- §3.3: last_checkin_at always equals the member's latest check-in row.
UPDATE members m
SET last_checkin_at = latest.checked_in
FROM (SELECT member_id, MAX(checked_in) AS checked_in FROM checkins GROUP BY member_id) latest
WHERE latest.member_id = m.id;

DO $$ BEGIN RAISE NOTICE '[seed] Seeding 90 days of check-ins... done'; END $$;

COMMIT;
