import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

import { createApi, type Api, type Connection } from './api';

export type Draft = { title: string; script: string; speed: number };

const EMPTY_DRAFT: Draft = { title: '', script: '', speed: 1 };
const DEFAULT_URL =
  process.env.EXPO_PUBLIC_API_URL ?? (Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : '');

type AppState = {
  api: Api;
  connection: Connection;
  setConnection: (connection: Connection) => void;
  draft: Draft;
  setDraft: (change: Partial<Draft>) => void;
  clearDraft: () => void;
};

const Context = createContext<AppState | null>(null);

function save(key: string, value: unknown) {
  AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {});
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [connection, setConnectionState] = useState<Connection>({ url: DEFAULT_URL, code: '' });
  const [draft, setDraftState] = useState<Draft>(EMPTY_DRAFT);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    AsyncStorage.multiGet(['connection', 'draft'])
      .then(([[, storedConnection], [, storedDraft]]) => {
        if (storedConnection) setConnectionState(JSON.parse(storedConnection));
        if (storedDraft) setDraftState({ ...EMPTY_DRAFT, ...JSON.parse(storedDraft) });
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => save('draft', draft), 400);
    return () => clearTimeout(timer);
  }, [draft, ready]);

  const setConnection = useCallback((next: Connection) => {
    setConnectionState(next);
    save('connection', next);
  }, []);
  const setDraft = useCallback((change: Partial<Draft>) => setDraftState((old) => ({ ...old, ...change })), []);
  const clearDraft = useCallback(() => setDraftState(EMPTY_DRAFT), []);
  const api = useMemo(() => createApi(connection), [connection]);

  const value = useMemo(
    () => ({ api, connection, setConnection, draft, setDraft, clearDraft }),
    [api, connection, setConnection, draft, setDraft, clearDraft],
  );
  return ready ? <Context value={value}>{children}</Context> : null;
}

export function useAppState() {
  const state = use(Context);
  if (!state) throw new Error('AppStateProvider is missing');
  return state;
}
