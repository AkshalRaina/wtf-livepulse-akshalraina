// Loads the gym list and activity feed, and the live snapshot whenever the
// selected gym changes. Live updates after that arrive over the WebSocket.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { useStore } from '../store/useStore';

// Loads gyms + feed; returned function is reused after a WebSocket reconnect.
export function useInitialData() {
  const setGyms = useStore((s) => s.setGyms);
  const setGymsError = useStore((s) => s.setGymsError);
  const setFeed = useStore((s) => s.setFeed);

  const load = useCallback(async () => {
    try {
      const [gyms, feed] = await Promise.all([api.gyms(), api.activity()]);
      setGyms(gyms);
      setFeed(feed);
    } catch (err) {
      setGymsError(err.message);
    }
  }, [setGyms, setGymsError, setFeed]);

  useEffect(() => { load(); }, [load]);
  return load;
}

// The selected gym from the store, refreshed from /live when the selection changes.
export function useGymData() {
  const gymId = useStore((s) => s.selectedGymId);
  const gym = useStore((s) => s.gyms.find((g) => g.id === s.selectedGymId));
  const updateGym = useStore((s) => s.updateGym);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!gymId) return;
    let cancelled = false;
    setError(null);
    api.live(gymId)
      .then(({ recent_events, active_anomalies, ...fresh }) => {
        if (!cancelled) updateGym(gymId, fresh);
      })
      .catch((err) => !cancelled && setError(err.message));
    return () => { cancelled = true; };
  }, [gymId, updateGym]);

  return { gym, error };
}
