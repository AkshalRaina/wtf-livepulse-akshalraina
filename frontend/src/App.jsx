// App shell: loads initial data, opens the WebSocket, and shows the current page.
import { useCallback } from 'react';
import { useStore } from './store/useStore';
import { useInitialData } from './hooks/useGymData';
import { useAnomalies } from './hooks/useAnomalies';
import { useWebSocket } from './hooks/useWebSocket';
import { Header } from './components/Header';
import { SummaryBar } from './components/SummaryBar';
import { Toasts } from './components/Toasts';
import { Dashboard } from './pages/Dashboard';
import { Analytics } from './pages/Analytics';
import { Anomalies } from './pages/Anomalies';

const PAGES = { dashboard: Dashboard, analytics: Analytics, anomalies: Anomalies };

export default function App() {
  const page = useStore((s) => s.page);
  const reloadGyms = useInitialData();
  const { reload: reloadAnomalies } = useAnomalies({ autoLoad: true });

  // After a reconnect, reload everything that may have changed while offline.
  const resync = useCallback(() => {
    reloadGyms();
    reloadAnomalies();
  }, [reloadGyms, reloadAnomalies]);
  useWebSocket(resync);

  const Page = PAGES[page];
  return (
    <>
      <Header />
      <main style={{ padding: '20px 28px', display: 'grid', gap: 16, maxWidth: 1600, margin: '0 auto' }}>
        <SummaryBar />
        <Page />
      </main>
      <Toasts />
    </>
  );
}
