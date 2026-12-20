// Recharts charts for the Analytics page, styled for the dark theme.
import {
  Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { rupees, shortName } from '../utils/format';

const AXIS = { stroke: '#64748b', fontSize: 13, tickLine: false, axisLine: false };
const TOOLTIP = {
  contentStyle: { background: '#1a1a2e', border: '1px solid #2a2a45', borderRadius: 8 },
  labelStyle: { color: '#e2e8f0' },
  itemStyle: { color: '#e2e8f0' },
  cursor: { fill: 'rgba(45, 212, 191, 0.06)' },
};
const PLAN_COLORS = { monthly: '#2dd4bf', quarterly: '#0f9b8e', annual: '#5eead4' };

// Axis label formatter with one unit for the whole axis, chosen from its largest value,
// so ticks never mix units (₹0, ₹0.6L, ₹1.2L ... or ₹0, ₹5K, ₹10K ...).
const axisRupees = (max) => (n) => {
  if (n === 0) return '₹0';
  if (max >= 1e5) return `₹${Number((n / 1e5).toFixed(1))}L`;
  if (max >= 1e3) return `₹${Number((n / 1e3).toFixed(1))}K`;
  return rupees(n);
};
const maxOf = (rows, key) => Math.max(0, ...rows.map((r) => Number(r[key]) || 0));

// Revenue per plan type (A02).
export function RevenueByPlanChart({ data }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
        <XAxis dataKey="plan_type" {...AXIS} tickFormatter={(p) => p[0].toUpperCase() + p.slice(1)} />
        <YAxis {...AXIS} tickFormatter={axisRupees(maxOf(data, 'revenue'))} width={56} />
        <Tooltip {...TOOLTIP} formatter={(v, _, item) => [`${rupees(v)} · ${item.payload.payments} payments`, 'Revenue']} />
        <Bar dataKey="revenue" radius={[6, 6, 0, 0]}>
          {data.map((d) => <Cell key={d.plan_type} fill={PLAN_COLORS[d.plan_type]} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

// New joiners vs renewals donut (A04).
export function NewVsRenewalChart({ mix }) {
  const data = [
    { name: 'New', value: mix.new_count, pct: mix.new_pct, color: '#2dd4bf' },
    { name: 'Renewal', value: mix.renewal_count, pct: mix.renewal_pct, color: '#64748b' },
  ];
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
      <ResponsiveContainer width="55%" height={200}>
        <PieChart>
          <Pie data={data} dataKey="value" innerRadius={55} outerRadius={82} paddingAngle={2} stroke="none">
            {data.map((d) => <Cell key={d.name} fill={d.color} />)}
          </Pie>
          <Tooltip {...TOOLTIP} formatter={(v, name) => [`${v} memberships`, name]} />
        </PieChart>
      </ResponsiveContainer>
      <div style={{ display: 'grid', gap: 12 }}>
        {data.map((d) => (
          <div key={d.name}>
            <div className="muted" style={{ fontSize: 13 }}>
              <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: d.color, marginRight: 6 }} />
              {d.name}
            </div>
            <div className="mono" style={{ fontSize: 22, fontWeight: 700 }}>{d.pct}%</div>
            <div className="muted" style={{ fontSize: 13 }}>{d.value} sold</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// All gyms ranked by 30-day revenue (A05); the selected gym is highlighted.
export function CrossGymChart({ data, selectedGymId }) {
  const rows = data.map((d) => ({ ...d, label: shortName(d.gym_name) }));
  return (
    <ResponsiveContainer width="100%" height={320}>
      <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }}>
        <XAxis type="number" {...AXIS} tickFormatter={axisRupees(maxOf(data, 'total_revenue'))} />
        <YAxis type="category" dataKey="label" {...AXIS} width={120} />
        <Tooltip {...TOOLTIP} formatter={(v, _, item) => [rupees(v), `#${item.payload.rank}`]} />
        <Bar dataKey="total_revenue" radius={[0, 6, 6, 0]}>
          {rows.map((d) => (
            <Cell key={d.gym_id} fill={d.gym_id === selectedGymId ? '#2dd4bf' : '#334155'} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
