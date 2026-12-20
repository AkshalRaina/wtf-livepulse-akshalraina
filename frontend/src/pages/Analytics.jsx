// Analytics (Module 2): heatmap, revenue by plan, new vs renewal, churn risk,
// cross-gym ranking. Reloads when the gym or date range changes.
import { useState } from 'react';
import { api } from '../api/client';
import { useFetch } from '../hooks/useFetch';
import { useStore } from '../store/useStore';
import { shortName } from '../utils/format';
import { Heatmap } from '../components/Heatmap';
import { ChurnTable } from '../components/ChurnTable';
import { CrossGymChart, NewVsRenewalChart, RevenueByPlanChart } from '../components/Charts';
import { ErrorBox, Skeleton } from '../components/Status';

const RANGES = ['7d', '30d', '90d'];

export function Analytics() {
  const gymId = useStore((s) => s.selectedGymId);
  const gym = useStore((s) => s.gyms.find((g) => g.id === s.selectedGymId));
  const [range, setRange] = useState('30d');

  const stats = useFetch(() => (gymId ? api.analytics(gymId, range) : Promise.resolve(null)), [gymId, range]);
  const ranking = useFetch(() => api.crossGym(), []);
  const data = stats.data;

  // Shared panel frame: title, then error, skeleton or content.
  const panel = (title, content, height = 200, extra = null) => (
    <div className="panel">
      <div className="panel-title" style={{ display: 'flex', justifyContent: 'space-between' }}>
        {title} {extra}
      </div>
      {stats.error ? <ErrorBox message={stats.error} />
        : stats.loading || !data ? <Skeleton height={height} /> : content()}
    </div>
  );

  const rangeFilter = (
    <span style={{ display: 'flex', gap: 4 }}>
      {RANGES.map((r) => (
        <button key={r} className={`btn ${range === r ? 'btn-active' : ''}`} style={{ padding: '2px 10px', fontSize: 12 }} onClick={() => setRange(r)}>
          {r}
        </button>
      ))}
    </span>
  );

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700 }}>
        Analytics <span className="muted" style={{ fontSize: 14, fontWeight: 400 }}>· {gym ? shortName(gym.name) : '…'}</span>
      </h1>

      {panel('Peak hours · last 7 days', () => <Heatmap cells={data.heatmap} />, 220)}

      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 16 }}>
        {panel(`Revenue by plan · last ${range}`, () => <RevenueByPlanChart data={data.revenue_by_plan} />, 220, rangeFilter)}
        {panel(`New vs renewal · last ${range}`, () => <NewVsRenewalChart mix={data.new_vs_renewal} />)}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        {panel(
          `Churn risk · ${data ? data.churn_risk.length : '…'} members`,
          () => <ChurnTable members={data.churn_risk} />,
          280,
        )}
        <div className="panel">
          <div className="panel-title">Revenue ranking · all gyms · last 30 days</div>
          {ranking.error ? <ErrorBox message={ranking.error} />
            : ranking.loading ? <Skeleton height={300} />
              : <CrossGymChart data={ranking.data} selectedGymId={gymId} />}
        </div>
      </div>
    </div>
  );
}
