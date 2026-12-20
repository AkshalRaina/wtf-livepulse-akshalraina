// Live connection to the backend (native WebSocket, no polling).
// Reconnects with backoff and reloads data after reconnecting, so nothing is missed.
import { useEffect } from 'react';
import { useStore } from '../store/useStore';

const wsUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;

export function useWebSocket(onReconnect) {
  const setConnected = useStore((s) => s.setConnected);
  const applyEvent = useStore((s) => s.applyEvent);

  useEffect(() => {
    let socket;
    let retryTimer;
    let retries = 0;
    let stopped = false;

    const connect = () => {
      socket = new WebSocket(wsUrl());

      socket.onopen = () => {
        setConnected(true);
        if (retries > 0) onReconnect?.(); // catch up on events missed while offline
        retries = 0;
      };

      socket.onmessage = (msg) => {
        try {
          applyEvent(JSON.parse(msg.data));
        } catch {
          // Ignore malformed messages; one bad event must not break the feed.
        }
      };

      socket.onclose = () => {
        setConnected(false);
        if (stopped) return;
        retries += 1;
        retryTimer = setTimeout(connect, Math.min(1000 * 2 ** retries, 10000));
      };
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      socket?.close();
    };
  }, [setConnected, applyEvent, onReconnect]);
}
