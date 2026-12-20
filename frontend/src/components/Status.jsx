// Loading and error placeholders used by every panel (no empty boxes, no "undefined").

// Shimmering skeleton block(s) while data loads.
export function Skeleton({ height = 18, width = '100%', rows = 1, gap = 10 }) {
  return (
    <div style={{ display: 'grid', gap }}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton" style={{ height, width }} />
      ))}
    </div>
  );
}

// Error message shown inside the panel that failed.
export function ErrorBox({ message, onRetry }) {
  return (
    <div role="alert" style={{ color: 'var(--red)', fontSize: 13, display: 'flex', gap: 12, alignItems: 'center' }}>
      <span>⚠ {message}</span>
      {onRetry && <button className="btn" onClick={onRetry}>Retry</button>}
    </div>
  );
}

// Friendly text when a list has no rows.
export function Empty({ children }) {
  return <p className="muted" style={{ fontSize: 13, padding: '12px 0' }}>{children}</p>;
}
