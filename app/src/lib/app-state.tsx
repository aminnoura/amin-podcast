import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

import { ApiError, createApi, type Api, type Connection, type Sound, type Voice } from './api';
import { DEFAULT_SOUND } from './sound';

export type Draft = { title: string; script: string; speed: number; sound: Sound };

const EMPTY_DRAFT: Draft = { title: '', script: '', speed: 1, sound: DEFAULT_SOUND };
const DEFAULT_URL =
  process.env.EXPO_PUBLIC_API_URL ?? (Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : '');

type AppState = {
  api: Api;
  /** Empty until the server has answered. */
  voices: Voice[];
  connection: Connection;
  setConnection: (connection: Connection) => void;
  draft: Draft;
  setDraft: (change: Partial<Draft>) => void;
  /** Hosts, music and speed stay for the next episode. */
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
  const clearDraft = useCallback(() => setDraftState((old) => ({ ...old, title: '', script: '' })), []);
  const api = useMemo(() => createApi(connection), [connection]);

  const [voices, setVoices] = useState<Voice[]>([]);
  useEffect(() => {
    if (!ready || !connection.code) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = () =>
      api.voices().then(
        (found) => active && setVoices(found),
        (e) => {
          // A wrong address or code needs the user; anything else may pass.
          if (active && !(e instanceof ApiError && e.status === 401)) timer = setTimeout(load, 5000);
        },
      );
    load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, connection.code, ready]);

  const value = useMemo(
    () => ({ api, voices, connection, setConnection, draft, setDraft, clearDraft }),
    [api, voices, connection, setConnection, draft, setDraft, clearDraft],
  );
  return ready ? <Context value={value}>{children}</Context> : null;
}

export function useAppState() {
  const state = use(Context);
  if (!state) throw new Error('AppStateProvider is missing');
  return state;
}
