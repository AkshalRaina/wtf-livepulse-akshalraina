// Selected gym's live KPIs: occupancy (M02, M03) and today's revenue (M04).
import { occupancyColor, rupees } from '../utils/format';
import { AnimatedNumber } from './AnimatedNumber';
import { LiveDot } from './LiveDot';
import { ErrorBox, Skeleton } from './Status';

// Live occupancy: count, % of capacity and colour band.
export function OccupancyCard({ gym, error }) {
  return (
    <div className="panel">
      <div className="panel-title" style={{ display: 'flex', justifyContent: 'space-between' }}>
        Live occupancy <LiveDot label={false} />
      </div>
      {error && <ErrorBox message={error} />}
      {!gym ? <Skeleton height={44} rows={2} /> : (() => {
        const color = occupancyColor(gym.capacity_pct);
        return (
          <>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
              <AnimatedNumber value={gym.current_occupancy} className={`kpi ${color}`} data-testid="occupancy-value" />
              <span className="muted">/ {gym.capacity} members</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12 }}>
              <div style={{ flex: 1, height: 8, background: '#24243f', borderRadius: 4, overflow: 'hidden' }}>
                <div style={{
                  width: `${Math.min(gym.capacity_pct, 100)}%`,
                  height: '100%',
                  background: `var(--${color})`,
                  transition: 'width 0.4s ease-out',
                }} />
              </div>
              <AnimatedNumber
                value={gym.capacity_pct}
                format={(n) => `${n.toFixed(1)}%`}
                className={`mono ${color}`}
                style={{ fontWeight: 700, minWidth: 56, textAlign: 'right' }}
                data-testid="occupancy-pct"
              />
            </div>
          </>
        );
      })()}
    </div>
  );
}

// Today's membership revenue at the selected gym.
export function RevenueCard({ gym }) {
  return (
    <div className="panel">
      <div className="panel-title">Today&apos;s revenue</div>
      {!gym ? <Skeleton height={44} rows={2} /> : (
        <>
          <AnimatedNumber value={gym.today_revenue} format={rupees} className="kpi" data-testid="revenue-value" />
          <p className="muted" style={{ marginTop: 12, fontSize: 13 }}>
            Membership payments since midnight · {gym.city}
          </p>
        </>
      )}
    </div>
  );
}
