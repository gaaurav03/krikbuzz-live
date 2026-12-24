import { useEffect, useRef, useState } from 'react';
import { matchSocketUrl } from '../services/socketUrl.js';

const MAX_BACKOFF_MS = 10_000;
const FATAL_CLOSE_CODES = new Set([4400, 4404]);

/**
 * Owns the WebSocket for a match. Tracks the last ball seq it has passed on, and on every
 * reconnect asks the server for `since=<lastSeq>` so missed balls are replayed in order.
 *
 * status: 'idle' | 'connecting' | 'replaying' | 'live' | 'reconnecting' | 'offline' | 'error'
 */
export function useMatchSocket({ matchId, initialSince, enabled, onMessage }) {
  const [status, setStatus] = useState('idle');
  const lastSeqRef = useRef(initialSince);
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  useEffect(() => {
    if (!enabled) return undefined;
    lastSeqRef.current = initialSince;

    let socket = null;
    let attempts = 0;
    let retryTimer = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      clearTimeout(retryTimer);
      setStatus(attempts === 0 ? 'connecting' : 'reconnecting');
      socket = new WebSocket(matchSocketUrl(matchId, lastSeqRef.current));

      socket.onmessage = (event) => {
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }
        if (message.type === 'welcome') setStatus('replaying');
        if (message.type === 'replay_complete') {
          attempts = 0;
          setStatus('live');
        }
        if (message.type === 'ball') {
          if (message.seq <= lastSeqRef.current) return; // duplicate after reconnect
          lastSeqRef.current = message.seq;
        }
        onMessageRef.current?.(message);
      };

      socket.onclose = (event) => {
        if (disposed) return;
        if (FATAL_CLOSE_CODES.has(event.code)) {
          setStatus('error');
          return;
        }
        if (!navigator.onLine) {
          setStatus('offline');
          return; // the 'online' listener reconnects
        }
        attempts += 1;
        const delay = Math.min(MAX_BACKOFF_MS, 500 * 2 ** (attempts - 1)) + Math.random() * 300;
        setStatus('reconnecting');
        retryTimer = setTimeout(connect, delay);
      };
      socket.onerror = () => socket?.close();
    };

    const handleOnline = () => {
      attempts = Math.max(attempts, 1);
      if (!socket || socket.readyState === WebSocket.CLOSED) connect();
    };
    const handleOffline = () => setStatus('offline');
    // Mobile browsers freeze background tabs: make sure we're connected when the fan comes back.
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && socket?.readyState === WebSocket.CLOSED) connect();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    connect();

    return () => {
      disposed = true;
      clearTimeout(retryTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
      socket?.close(1000, 'unmount');
    };
  }, [matchId, initialSince, enabled]);

  return { status, lastSeq: lastSeqRef };
}
