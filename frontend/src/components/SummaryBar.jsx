// All-gym totals (S06): members inside now, today's revenue, active anomalies.
import { useStore, selectActiveCount } from '../store/useStore';
import { rupees } from '../utils/format';
import { AnimatedNumber } from './AnimatedNumber';
import { Skeleton } from './Status';

export function SummaryBar() {
  const gyms = useStore((s) => s.gyms);
  const activeAnomalies = useStore(selectActiveCount);
  const loading = !gyms.length;

  const inside = gyms.reduce((sum, g) => sum + g.current_occupancy, 0);
  const revenue = gyms.reduce((sum, g) => sum + g.today_revenue, 0);

  const items = [
    { label: 'Checked in now · all gyms', value: inside, testId: 'total-occupancy' },
    { label: "Today's revenue · all gyms", value: revenue, format: rupees },
    { label: 'Active anomalies', value: activeAnomalies, alert: activeAnomalies > 0 },
  ];

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
      {items.map((item) => (
        <div key={item.label} className="panel" style={{ padding: '14px 20px' }}>
          <div className="panel-title" style={{ marginBottom: 6 }}>{item.label}</div>
          {loading ? <Skeleton height={30} width="50%" /> : (
            <AnimatedNumber
              value={item.value}
              format={item.format}
              className={`mono ${item.alert ? 'red' : ''}`}
              style={{ fontSize: 28, fontWeight: 700 }}
              data-testid={item.testId}
            />
          )}
        </div>
      ))}
    </div>
  );
}
