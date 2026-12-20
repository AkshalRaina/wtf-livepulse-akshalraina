// Live Dashboard (Module 1): selected gym's KPIs, all-gym grid, anomalies for
// the gym, simulator controls, and the cross-gym activity feed.
import { useGymData } from '../hooks/useGymData';
import { useStore } from '../store/useStore';
import { anomalyLabel, clock, shortName } from '../utils/format';
import { OccupancyCard, RevenueCard } from '../components/KpiCards';
import { GymGrid } from '../components/GymGrid';
import { ActivityFeed } from '../components/ActivityFeed';
import { SimulatorPanel } from '../components/SimulatorPanel';
import { Empty, ErrorBox, Skeleton } from '../components/Status';

export function Dashboard() {
  const { gym, error } = useGymData();

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 400px', gap: 16, alignItems: 'start' }}>
      <div style={{ display: 'grid', gap: 16 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700 }}>
          {gym ? shortName(gym.name) : 'Loading…'}
          {gym && <span className="muted" style={{ fontSize: 14, fontWeight: 400, marginLeft: 10 }}>
            {gym.city} · open {gym.opens_at?.slice(0, 5)}–{gym.closes_at?.slice(0, 5)}
          </span>}
        </h1>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <OccupancyCard gym={gym} error={error} />
          <RevenueCard gym={gym} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 16, alignItems: 'start' }}>
          <GymGrid />
          <div style={{ display: 'grid', gap: 16 }}>
            <GymAnomalies gymId={gym?.id} />
            <SimulatorPanel />
          </div>
        </div>
      </div>
      <div style={{ position: 'sticky', top: 76, height: 'calc(100vh - 92px)', display: 'flex' }}>
        <ActivityFeed />
      </div>
    </div>
  );
}

// Active anomalies at the selected gym.
function GymAnomalies({ gymId }) {
  // Select the stable list, filter after (a selector returning a new array re-renders forever).
  const all = useStore((s) => s.anomalies);
  const loaded = useStore((s) => s.anomaliesLoaded);
  const error = useStore((s) => s.anomaliesError);
  const anomalies = all.filter((a) => a.gym_id === gymId && !a.resolved);
  return (
    <div className="panel">
      <div className="panel-title">Active anomalies · this gym</div>
      {error && <ErrorBox message={`Anomalies unavailable: ${error}`} />}
      {!loaded && !error && <Skeleton height={26} rows={2} />}
      {loaded && !anomalies.length && <Empty>All clear.</Empty>}
      {anomalies.map((a) => (
        <div key={a.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '6px 0' }}>
          <span className={`tag tag-${a.severity}`}>{anomalyLabel(a.type)}</span>
          <span className="muted mono" style={{ fontSize: 13, marginLeft: 'auto' }}>{clock(a.detected_at)}</span>
        </div>
      ))}
    </div>
  );
}
