// Simulator controls (§3.4): Start / Pause, speed 1x / 5x / 10x, Reset.
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { ErrorBox } from './Status';

const SPEEDS = [1, 5, 10];

export function SimulatorPanel() {
  const [status, setStatus] = useState({ status: 'paused', speed: 1 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const running = status.status === 'running';

  // Current state on load.
  useEffect(() => {
    api.simStatus().then(setStatus).catch((err) => setError(err.message));
  }, []);

  // Runs one control call; keeps the buttons disabled meanwhile.
  const run = async (call) => {
    setBusy(true);
    setError(null);
    try {
      const result = await call();
      setStatus((s) => ({ ...s, ...result, status: result.status === 'reset' ? 'paused' : result.status }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  // Changing speed while running restarts at the new speed.
  const chooseSpeed = (speed) => {
    if (running) run(() => api.simStart(speed));
    else setStatus((s) => ({ ...s, speed }));
  };

  return (
    <div className="panel">
      <div className="panel-title" style={{ display: 'flex', justifyContent: 'space-between' }}>
        Simulator
        <span className={`tag ${running ? 'tag-ok' : 'tag-muted'}`} data-testid="sim-status">
          {running ? `Running · ${status.speed}x` : 'Paused'}
        </span>
      </div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button
          className="btn btn-accent"
          disabled={busy}
          data-testid="sim-toggle"
          onClick={() => run(running ? api.simStop : () => api.simStart(status.speed))}
        >
          {running ? '❚❚ Pause' : '▶ Start'}
        </button>

        <div style={{ display: 'flex', gap: 4 }}>
          {SPEEDS.map((s) => (
            <button
              key={s}
              className={`btn ${status.speed === s ? 'btn-active' : ''}`}
              disabled={busy}
              onClick={() => chooseSpeed(s)}
            >
              {s}x
            </button>
          ))}
        </div>

        <button className="btn" disabled={busy} style={{ marginLeft: 'auto' }} onClick={() => run(api.simReset)}>
          ↺ Reset
        </button>
      </div>

      <p className="muted" style={{ fontSize: 13, marginTop: 12 }}>
        Writes real check-ins, check-outs and payments every 2 seconds. Reset closes all open check-ins.
      </p>
      {error && <div style={{ marginTop: 10 }}><ErrorBox message={error} /></div>}
    </div>
  );
}
