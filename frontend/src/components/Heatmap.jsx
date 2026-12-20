// 7-day peak hours heatmap (A01): check-ins per hour (columns) per weekday (rows).
// Darker teal = busier. Built with a CSS grid; data comes from the materialized view.
import styles from './Heatmap.module.css';

const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
const HOURS = Array.from({ length: 19 }, (_, i) => i + 5); // 05:00-23:00

export function Heatmap({ cells }) {
  const counts = {};
  for (const c of cells) counts[`${c.day_of_week}-${c.hour_of_day}`] = c.checkin_count;
  const max = Math.max(1, ...cells.map((c) => c.checkin_count));

  return (
    <div className={styles.grid} style={{ gridTemplateColumns: `40px repeat(${HOURS.length}, 1fr)` }}>
      <span />
      {HOURS.map((h) => <span key={h} className={styles.hour}>{h}</span>)}
      {DAYS.map(([dow, label]) => (
        <Row key={dow} dow={dow} label={label} counts={counts} max={max} />
      ))}
    </div>
  );
}

// One weekday: a label and one cell per hour.
function Row({ dow, label, counts, max }) {
  return (
    <>
      <span className={styles.day}>{label}</span>
      {HOURS.map((h) => {
        const n = counts[`${dow}-${h}`] || 0;
        return (
          <span
            key={h}
            className={styles.cell}
            title={`${label} ${String(h).padStart(2, '0')}:00 · ${n} check-ins`}
            style={{ background: n ? `rgba(45, 212, 191, ${0.08 + 0.92 * (n / max)})` : '#1f1f36' }}
          />
        );
      })}
    </>
  );
}
