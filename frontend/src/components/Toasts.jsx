// Pop-up notifications for newly detected anomalies (bottom right, auto-hide).
import { useStore } from '../store/useStore';
import styles from './Toasts.module.css';

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const closeToast = useStore((s) => s.closeToast);

  return (
    <div className={styles.stack}>
      {toasts.map((t) => (
        <div key={t.id} className={`${styles.toast} ${styles[t.severity]}`} role="status">
          <strong>{t.severity === 'critical' ? 'Critical anomaly' : 'Warning'}</strong>
          <p>{t.message}</p>
          <button className={styles.close} onClick={() => closeToast(t.id)} aria-label="Close">×</button>
        </div>
      ))}
    </div>
  );
}
