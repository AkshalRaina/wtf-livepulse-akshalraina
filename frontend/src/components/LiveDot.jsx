// Connection indicator: pulsing green when the WebSocket is live, red when not.
import { useStore } from '../store/useStore';
import styles from './LiveDot.module.css';

export function LiveDot({ label = true }) {
  const connected = useStore((s) => s.connected);
  return (
    <span className={styles.wrap} data-testid="live-dot" data-connected={connected}>
      <span className={`${styles.dot} ${connected ? styles.on : styles.off}`} />
      {label && <span className={styles.label}>{connected ? 'LIVE' : 'OFFLINE'}</span>}
    </span>
  );
}
