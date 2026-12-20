// Churn risk (A03): active members silent for 45+ days, most at risk first.
import { daysAgo, dateTime } from '../utils/format';
import { Empty } from './Status';

export function ChurnTable({ members }) {
  if (!members.length) return <Empty>No members at risk. Everyone checked in within 45 days.</Empty>;

  return (
    <div style={{ maxHeight: 320, overflowY: 'auto' }}>
      <table>
        <thead>
          <tr><th>Member</th><th>Last check-in</th><th>Days</th><th>Risk</th></tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.id}>
              <td>{m.name}</td>
              <td className="muted">{dateTime(m.last_checkin_at)}</td>
              <td className="mono">{daysAgo(m.last_checkin_at)}</td>
              <td>
                <span className={`tag ${m.risk_level === 'critical' ? 'tag-critical' : 'tag-warning'}`}>
                  {m.risk_level === 'critical' ? 'Critical' : 'High'}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
