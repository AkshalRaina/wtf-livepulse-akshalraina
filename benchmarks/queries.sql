-- The 6 benchmark queries from spec §8, run with EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
-- against the seeded database. $1 is Bandra West's gym id, looked up first.
-- Run: docker compose exec -T db psql -U wtf -d wtf_livepulse < benchmarks/queries.sql
SELECT id AS gym_id FROM gyms WHERE name LIKE '%Bandra%' \gset
\echo '=== Q1 Live occupancy, single gym (idx_checkins_live_occupancy) ==='
EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT COUNT(*) FROM checkins WHERE gym_id = :'gym_id' AND checked_out IS NULL;
\echo '=== Q2 Today''s revenue, single gym (idx_payments_gym_date) ==='
EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT SUM(amount) FROM payments WHERE gym_id = :'gym_id' AND paid_at >= CURRENT_DATE;
\echo '=== Q3 Churn risk members (idx_members_churn_risk) ==='
EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT id, name, last_checkin_at FROM members WHERE status = 'active' AND last_checkin_at < NOW() - INTERVAL '45 days';
\echo '=== Q4 Peak hour heatmap, 7 days (materialized view unique index) ==='
EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT * FROM gym_hourly_stats WHERE gym_id = :'gym_id';
\echo '=== Q5 Cross-gym revenue, 30 days (idx_payments_date) ==='
EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT gym_id, SUM(amount) AS total FROM payments WHERE paid_at >= NOW() - INTERVAL '30 days' GROUP BY gym_id ORDER BY total DESC;
\echo '=== Q6 Active anomalies, all gyms (idx_anomalies_active) ==='
EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT * FROM anomalies WHERE resolved = FALSE ORDER BY detected_at DESC;
\echo '=== Q6b Same query with seq scans disabled, to show the partial index idx_anomalies_active_recent is used ==='
SET enable_seqscan = off;
EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT * FROM anomalies WHERE resolved = FALSE ORDER BY detected_at DESC;
RESET enable_seqscan;
