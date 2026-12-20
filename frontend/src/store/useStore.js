// App state (Zustand): gyms, activity feed, anomalies, connection and UI state.
// WebSocket events land here through applyEvent().
import { create } from 'zustand';

const FEED_SIZE = 20;
let toastSeq = 0;

// Replaces one gym in the list with updated fields.
const patchGym = (gyms, gymId, fields) =>
  gyms.map((g) => (g.id === gymId ? { ...g, ...fields } : g));

export const useStore = create((set, get) => ({
  page: 'dashboard',
  gyms: [],
  gymsError: null,
  selectedGymId: null,
  feed: [],
  anomalies: [],
  anomaliesLoaded: false,
  anomaliesError: null,
  readIds: new Set(),     // anomalies already seen on the Anomalies page
  connected: false,
  liveError: null,        // shown in the activity feed when live updates fail
  toasts: [],

  setPage: (page) => set({ page }),
  setConnected: (connected) => set({ connected }),
  setLiveError: (liveError) => set({ liveError }),

  setGyms: (gyms) => set((s) => ({
    gyms,
    gymsError: null,
    selectedGymId: s.selectedGymId || gyms[0]?.id || null,
  })),
  setGymsError: (gymsError) => set({ gymsError }),
  selectGym: (selectedGymId) => set({ selectedGymId }),
  updateGym: (gymId, fields) => set((s) => ({ gyms: patchGym(s.gyms, gymId, fields) })),

  setFeed: (feed) => set({ feed: feed.slice(0, FEED_SIZE) }),
  setAnomalies: (anomalies) => set({ anomalies, anomaliesLoaded: true, anomaliesError: null }),
  setAnomaliesError: (anomaliesError) => set({ anomaliesError, anomaliesLoaded: true }),

  // Marks every active anomaly as read (clears the nav badge).
  markAllRead: () => set((s) => ({
    readIds: new Set([...s.readIds, ...s.anomalies.map((a) => a.id)]),
  })),

  updateAnomaly: (id, fields) => set((s) => ({
    anomalies: s.anomalies.map((a) => (a.id === id ? { ...a, ...fields } : a)),
  })),

  pushToast: (toast) => {
    const id = ++toastSeq;
    set((s) => ({ toasts: [...s.toasts, { id, ...toast }] }));
    setTimeout(() => get().closeToast(id), 6000);
  },
  closeToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  // Applies one WebSocket event (assignment §6.2) to the state.
  applyEvent: (event) => {
    const s = get();
    const gym = s.gyms.find((g) => g.id === event.gym_id);
    const addToFeed = () => set((st) => ({
      feed: [{ ...event, gym_name: gym?.name }, ...st.feed].slice(0, FEED_SIZE),
    }));

    switch (event.type) {
      case 'CHECKIN_EVENT':
      case 'CHECKOUT_EVENT':
        s.updateGym(event.gym_id, {
          current_occupancy: event.current_occupancy,
          capacity_pct: event.capacity_pct,
        });
        addToFeed();
        break;
      case 'PAYMENT_EVENT':
        s.updateGym(event.gym_id, { today_revenue: event.today_total });
        addToFeed();
        break;
      case 'ANOMALY_DETECTED':
        set((st) => ({
          anomalies: [{
            id: event.anomaly_id,
            gym_id: event.gym_id,
            gym_name: event.gym_name,
            type: event.anomaly_type,
            severity: event.severity,
            message: event.message,
            detected_at: event.detected_at || new Date().toISOString(),
            resolved: false,
            dismissed: false,
          }, ...st.anomalies.filter((a) => a.id !== event.anomaly_id)],
        }));
        s.pushToast({ severity: event.severity, message: event.message });
        break;
      case 'ANOMALY_RESOLVED':
        s.updateAnomaly(event.anomaly_id, { resolved: true, resolved_at: event.resolved_at });
        break;
      default:
        break;
    }
  },
}));

// Unread badge: active, not dismissed, not yet seen.
export const selectUnread = (s) =>
  s.anomalies.filter((a) => !a.resolved && !a.dismissed && !s.readIds.has(a.id)).length;

// Active anomalies (summary bar count).
export const selectActiveCount = (s) => s.anomalies.filter((a) => !a.resolved).length;
