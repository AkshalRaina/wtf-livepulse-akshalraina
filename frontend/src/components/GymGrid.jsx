// Every gym's live occupancy, busiest first, so the busiest gym is obvious at a glance.
// Clicking a gym selects it.
import { useStore } from '../store/useStore';
import { occupancyColor, shortName } from '../utils/format';
import { ErrorBox, Skeleton } from './Status';
import styles from './GymGrid.module.css';

export function GymGrid() {
  const gyms = useStore((s) => s.gyms);
  const gymsError = useStore((s) => s.gymsError);
  const selectedGymId = useStore((s) => s.selectedGymId);
  const selectGym = useStore((s) => s.selectGym);

  const sorted = [...gyms].sort((a, b) => b.capacity_pct - a.capacity_pct);

  return (
    <div className="panel">
      <div className="panel-title">All gyms · busiest first</div>
      {gymsError && <ErrorBox message={gymsError} />}
      {!gyms.length && !gymsError && <Skeleton height={22} rows={6} />}
      <div className={styles.list}>
        {sorted.map((g) => {
          const color = occupancyColor(g.capacity_pct);
          return (
            <button
              key={g.id}
              className={`${styles.row} ${g.id === selectedGymId ? styles.selected : ''}`}
              onClick={() => selectGym(g.id)}
            >
              <span className={styles.name}>{shortName(g.name)}</span>
              <span className={styles.bar}>
                <span style={{ width: `${Math.min(g.capacity_pct, 100)}%`, background: `var(--${color})` }} />
              </span>
              <span className={`mono ${color} ${styles.pct}`}>{g.capacity_pct.toFixed(0)}%</span>
              <span className={`mono muted ${styles.count}`}>{g.current_occupancy}/{g.capacity}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
