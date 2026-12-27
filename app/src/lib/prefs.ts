import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

/** Small things remembered on this device. */
export async function readPref<T>(key: string, fallback: T): Promise<T> {
  try {
    const stored = await AsyncStorage.getItem(key);
    return stored === null ? fallback : (JSON.parse(stored) as T);
  } catch {
    return fallback;
  }
}

export function savePref(key: string, value: unknown) {
  AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {});
}

export const positionKey = (episodeId: string) => `position:${episodeId}`;

export function usePref<T>(key: string, fallback: T) {
  const [value, setValue] = useState(fallback);
  useEffect(() => {
    let active = true;
    // `null` means nothing was saved, so the fallback already in place is right.
    readPref<T | null>(key, null).then((saved) => {
      if (active && saved !== null) setValue(saved);
    });
    return () => {
      active = false;
    };
  }, [key]);
  const set = useCallback(
    (next: T) => {
      setValue(next);
      savePref(key, next);
    },
    [key],
  );
  return [value, set] as const;
}
