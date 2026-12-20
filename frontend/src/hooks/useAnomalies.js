// Anomalies (active + resolved in the last 24h) and dismiss().
// App loads them once (autoLoad); pages reuse the hook for dismiss only.
// New and resolved anomalies then arrive over the WebSocket.
import { useCallback, useEffect } from 'react';
import { api } from '../api/client';
import { useStore } from '../store/useStore';

export function useAnomalies({ autoLoad = false } = {}) {
  const anomalies = useStore((s) => s.anomalies);
  const loaded = useStore((s) => s.anomaliesLoaded);
  const error = useStore((s) => s.anomaliesError);
  const setAnomalies = useStore((s) => s.setAnomalies);
  const setError = useStore((s) => s.setAnomaliesError);
  const updateAnomaly = useStore((s) => s.updateAnomaly);

  const load = useCallback(async () => {
    try {
      setAnomalies(await api.anomalies());
    } catch (err) {
      setError(err.message);
    }
  }, [setAnomalies, setError]);

  useEffect(() => { if (autoLoad) load(); }, [autoLoad, load]);

  // Dismisses a warning; returns an error message or null.
  const dismiss = useCallback(async (id) => {
    try {
      const updated = await api.dismiss(id);
      updateAnomaly(id, { dismissed: updated.dismissed });
      return null;
    } catch (err) {
      return err.message;
    }
  }, [updateAnomaly]);

  return { anomalies, loading: !loaded, error, reload: load, dismiss };
}
