// Top navigation: brand, page tabs (with unread anomaly badge), gym selector, live status.
import { useStore, selectUnread } from '../store/useStore';
import { shortName } from '../utils/format';
import { LiveDot } from './LiveDot';
import styles from './Header.module.css';

const PAGES = [
  { id: 'dashboard', label: 'Live Dashboard' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'anomalies', label: 'Anomalies' },
];

export function Header() {
  const page = useStore((s) => s.page);
  const setPage = useStore((s) => s.setPage);
  const gyms = useStore((s) => s.gyms);
  const selectedGymId = useStore((s) => s.selectedGymId);
  const selectGym = useStore((s) => s.selectGym);
  const unread = useStore(selectUnread);

  return (
    <header className={styles.header}>
      <div className={styles.brand}>
        WTF <span>LivePulse</span>
      </div>

      <nav className={styles.nav}>
        {PAGES.map((p) => (
          <button
            key={p.id}
            className={`${styles.tab} ${page === p.id ? styles.active : ''}`}
            onClick={() => setPage(p.id)}
          >
            {p.label}
            {/* key={unread}: the badge remounts on every count change, so its pop animation flashes again */}
            {p.id === 'anomalies' && unread > 0 && (
              <span key={unread} className={styles.badge} data-testid="anomaly-badge">{unread}</span>
            )}
          </button>
        ))}
      </nav>

      <div className={styles.right}>
        <select
          className={styles.select}
          data-testid="gym-select"
          value={selectedGymId || ''}
          onChange={(e) => selectGym(e.target.value)}
          disabled={!gyms.length}
        >
          {!gyms.length && <option value="">Loading gyms…</option>}
          {gyms.map((g) => (
            <option key={g.id} value={g.id}>{shortName(g.name)} · {g.city}</option>
          ))}
        </select>
        <LiveDot />
      </div>
    </header>
  );
}
