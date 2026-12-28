import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

const SAVE_AFTER = 300; // ms, so typing doesn't write on every key

export type Store<T> = {
  get: () => T;
  set: (next: T | ((old: T) => T)) => void;
  use: () => T;
};
type Saved = { read: (text: string | null) => void; flush: () => void };

const saved = new Map<string, Saved>();

/** A value that every screen sees change at once. With a key, it is also kept on this device. */
export function createStore<T>(fallback: T, key?: string): Store<T> {
  let value = fallback;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((listener) => listener());
  const flush = () => {
    if (!timer || !key) return;
    clearTimeout(timer);
    timer = null;
    AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {});
  };
  const store: Store<T> = {
    get: () => value,
    set: (next) => {
      const changed = typeof next === 'function' ? (next as (old: T) => T)(value) : next;
      if (Object.is(changed, value)) return;
      value = changed;
      if (key) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(flush, SAVE_AFTER);
      }
      tell();
    },
    use: () => {
      const subscribe = (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      };
      return useSyncExternalStore(subscribe, store.get, store.get);
    },
  };
  if (key) {
    saved.set(key, {
      flush,
      read: (text) => {
        if (text === null) return;
        try {
          const found = JSON.parse(text);
          const isObject = (x: unknown) => typeof x === 'object' && x !== null && !Array.isArray(x);
          // Settings added in a later version get their defaults.
          value = isObject(fallback) && isObject(found) ? { ...fallback, ...found } : found;
          tell();
        } catch {
          // Unreadable: the fallback stays.
        }
      },
    });
  }
  return store;
}

/** Reads everything once, before the first screen. */
export async function loadStores() {
  try {
    for (const [key, text] of await AsyncStorage.multiGet([...saved.keys()])) saved.get(key)?.read(text);
  } catch {
    // The app still works, it only starts empty.
  }
}

const flushAll = () => saved.forEach((store) => store.flush());
AppState.addEventListener('change', (state) => state !== 'active' && flushAll());
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushAll);
  // Another tab changed something: without this, the older copy here would overwrite it.
  window.addEventListener('storage', (e) => e.key && saved.get(e.key)?.read(e.newValue));
}
