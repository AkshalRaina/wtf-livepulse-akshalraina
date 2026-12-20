// Last 20 events across all gyms (M05). Newest on top; the list scrolls back to
// the top when an event arrives, and the oldest drop off the end.
import { useEffect, useRef } from 'react';
import { useStore } from '../store/useStore';
import { clock, rupees, shortName } from '../utils/format';
import { Empty, ErrorBox, Skeleton } from './Status';
import styles from './ActivityFeed.module.css';

const LABELS = {
  CHECKIN_EVENT: { text: 'Check-in', cls: styles.in },
  CHECKOUT_EVENT: { text: 'Check-out', cls: styles.out },
  PAYMENT_EVENT: { text: 'Payment', cls: styles.pay },
};

export function ActivityFeed() {
  const feed = useStore((s) => s.feed);
  const gyms = useStore((s) => s.gyms);
  const gymsError = useStore((s) => s.gymsError);
  const liveError = useStore((s) => s.liveError);
  const listRef = useRef(null);

  // Auto-scroll to the newest event.
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [feed]);

  const loading = !gyms.length && !gymsError;

  return (
    <div className="panel" style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
      <div className="panel-title">Activity · all gyms</div>
      {gymsError && <ErrorBox message={`Feed unavailable: ${gymsError}`} />}
      {liveError && !gymsError && <ErrorBox message={liveError} />}
      {loading && <Skeleton height={34} rows={8} />}
      {!loading && !feed.length && !gymsError && <Empty>No activity yet. Start the simulator to see live events.</Empty>}
      <ul className={styles.list} ref={listRef} data-testid="activity-feed">
        {feed.map((e, i) => {
          const label = LABELS[e.type] || { text: e.type, cls: '' };
          return (
            <li key={`${e.type}-${e.timestamp}-${e.member_name}-${i}`} className={styles.item} data-testid="feed-item">
              <span className={`${styles.type} ${label.cls}`}>{label.text}</span>
              <span className={styles.who}>
                {e.member_name}
                {e.type === 'PAYMENT_EVENT' && <span className="mono"> · {rupees(e.amount)}</span>}
                <small className="muted">{shortName(e.gym_name)}</small>
              </span>
              <span className="mono muted" style={{ fontSize: 13 }}>{clock(e.timestamp)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
