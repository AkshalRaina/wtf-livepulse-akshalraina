-- 003: Materialized view for the 7-day peak-hours heatmap (Q4).
-- The GROUP BY over check-ins is computed once per refresh, not on every request.
-- The backend refreshes it every 15 minutes with:
--   REFRESH MATERIALIZED VIEW CONCURRENTLY gym_hourly_stats;

CREATE MATERIALIZED VIEW gym_hourly_stats AS
  SELECT
    gym_id,
    EXTRACT(DOW FROM checked_in)::INTEGER  AS day_of_week, -- 0 = Sunday, 6 = Saturday
    EXTRACT(HOUR FROM checked_in)::INTEGER AS hour_of_day,
    COUNT(*)                               AS checkin_count
  FROM checkins
  WHERE checked_in >= NOW() - INTERVAL '7 days'
  GROUP BY gym_id, day_of_week, hour_of_day;

-- Needed for REFRESH ... CONCURRENTLY (reads are not blocked during a refresh),
-- and serves "WHERE gym_id = $1" lookups.
CREATE UNIQUE INDEX idx_gym_hourly_stats_key
  ON gym_hourly_stats (gym_id, day_of_week, hour_of_day);
