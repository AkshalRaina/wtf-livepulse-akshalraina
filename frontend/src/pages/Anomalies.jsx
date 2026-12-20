// Anomaly Log (Module 3): active anomalies plus those resolved in the last 24 hours.
// Warnings can be dismissed with a confirmation click. Visiting clears the badge.
import { useEffect, useState } from 'react';
import { useAnomalies } from '../hooks/useAnomalies';
import { useStore } from '../store/useStore';
import { anomalyLabel, dateTime, shortName } from '../utils/format';
import { Empty, ErrorBox, Skeleton } from '../components/Status';

export function Anomalies() {
  const { anomalies, loading, error, reload, dismiss } = useAnomalies();
  const markAllRead = useStore((s) => s.markAllRead);

  // Everything on screen counts as read.
  useEffect(() => { markAllRead(); }, [anomalies, markAllRead]);

  const active = anomalies.filter((a) => !a.resolved).length;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700 }}>
        Anomalies <span className="muted" style={{ fontSize: 14, fontWeight: 400 }}>· {active} active</span>
      </h1>
      <div className="panel">
        <div className="panel-title">Anomaly log · resolved items stay for 24 hours</div>
        {error && <ErrorBox message={error} onRetry={reload} />}
        {loading && !error && <Skeleton height={32} rows={4} />}
        {!loading && !error && !anomalies.length && <Empty>No anomalies. All gyms are operating normally.</Empty>}
        {!loading && anomalies.length > 0 && (
          <table data-testid="anomaly-table">
            <thead>
              <tr>
                <th>Gym</th><th>Anomaly type</th><th>Severity</th><th>Time detected</th>
                <th>Status</th><th>Details</th><th />
              </tr>
            </thead>
            <tbody>
              {anomalies.map((a) => <AnomalyRow key={a.id} anomaly={a} onDismiss={dismiss} />)}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// One row, with a two-step Dismiss button for active warnings.
function AnomalyRow({ anomaly: a, onDismiss }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState(null);
  const canDismiss = a.severity === 'warning' && !a.resolved && !a.dismissed;

  const status = a.resolved ? ['Resolved', 'tag-ok'] : a.dismissed ? ['Dismissed', 'tag-muted'] : ['Active', `tag-${a.severity}`];

  const handleDismiss = async () => {
    if (!confirming) return setConfirming(true);
    setError(await onDismiss(a.id));
    setConfirming(false);
  };

  return (
    <tr style={{ opacity: a.resolved ? 0.55 : 1 }}>
      <td>{shortName(a.gym_name)}</td>
      <td>{anomalyLabel(a.type)}</td>
      <td><span className={`tag tag-${a.severity}`}>{a.severity}</span></td>
      <td className="mono muted" style={{ fontSize: 13 }}>{dateTime(a.detected_at)}</td>
      <td><span className={`tag ${status[1]}`}>{status[0]}</span></td>
      <td className="muted" style={{ fontSize: 13, maxWidth: 380 }}>{a.message}</td>
      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
        {canDismiss && (
          <>
            <button className={`btn ${confirming ? 'btn-accent' : ''}`} onClick={handleDismiss} onBlur={() => setConfirming(false)}>
              {confirming ? 'Confirm dismiss' : 'Dismiss'}
            </button>
            {error && <div className="red" style={{ fontSize: 13 }}>{error}</div>}
          </>
        )}
      </td>
    </tr>
  );
}
