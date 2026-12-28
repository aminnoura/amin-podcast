import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState as Phone, Platform } from 'react-native';

import { ApiError, createApi, type Api, type Connection, type Voice } from './api';
import { connection as saved, loadDevice, online, outbox, voicesSeen } from './device';
import { refreshLibrary, sendWaiting } from './library';

const DEFAULT: Connection = {
  url: process.env.EXPO_PUBLIC_API_URL ?? (Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : ''),
  code: '',
};
const RETRY = 10_000;

type AppState = {
  api: Api;
  /** Empty until the server has answered once. */
  voices: Voice[];
  connection: Connection;
  connected: boolean;
  setConnection: (connection: Connection) => void;
};

const Context = createContext<AppState | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const connection = saved.use() ?? DEFAULT;
  const voices = voicesSeen.use();
  const isOnline = online.use();
  const waiting = outbox.use().some((item) => !item.error);
  const connected = Boolean(connection.url && connection.code);
  const { url, code } = connection;
  const api = useMemo(() => createApi({ url, code }, online.set), [url, code]);

  useEffect(() => {
    loadDevice().finally(() => setReady(true));
  }, []);

  // At the start and each time the server can be reached again.
  useEffect(() => {
    if (!ready || !connected || !isOnline) return;
    api.voices().then(voicesSeen.set).catch(() => {});
    sendWaiting(api).then(() => refreshLibrary(api)).catch(() => {});
  }, [api, connected, isOnline, ready]);

  // Looks for the server while it is out of reach, and sends work the server was too busy for.
  useEffect(() => {
    if (!ready || !connected) return;
    const look = () => {
      if (!online.get()) api.health().catch(() => {});
      else if (waiting) sendWaiting(api).then(() => refreshLibrary(api)).catch(() => {});
    };
    const timer = isOnline && !waiting ? null : setInterval(look, RETRY);
    const phone = Phone.addEventListener('change', (state) => state === 'active' && look());
    return () => {
      if (timer) clearInterval(timer);
      phone.remove();
    };
  }, [api, connected, isOnline, ready, waiting]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const lost = () => online.set(false);
    const back = () => api.health().catch(() => {});
    window.addEventListener('offline', lost);
    window.addEventListener('online', back);
    if (!navigator.onLine) lost();
    return () => {
      window.removeEventListener('offline', lost);
      window.removeEventListener('online', back);
    };
  }, [api]);

  const setConnection = useCallback((next: Connection) => saved.set(next), []);
  const value = useMemo(
    () => ({ api, voices, connection, connected, setConnection }),
    [api, voices, connection, connected, setConnection],
  );
  return ready ? <Context value={value}>{children}</Context> : null;
}

export function useAppState() {
  const state = use(Context);
  if (!state) throw new Error('AppStateProvider is missing');
  return state;
}

export const isWrongCode = (error: unknown) => error instanceof ApiError && error.status === 401;
