import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { online } from './device';
import { messageOf } from './format';

type Options<T> = {
  keepGoing: (data: T) => boolean;
  /** What this device kept, shown until the server answers. */
  kept?: () => Promise<T | null>;
};

/** Loads on focus, then again every 1.5 s for as long as `keepGoing` says so. */
export function usePoll<T>(load: () => Promise<T>, { keepGoing, kept }: Options<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [run, setRun] = useState(0);
  const isOnline = online.use(); // tries again when the connection is back

  useFocusEffect(
    useCallback(() => {
      let active = true;
      let timer: ReturnType<typeof setTimeout>;
      async function tick() {
        try {
          const next = await load();
          if (!active) return;
          setData(next);
          setError(null);
          if (keepGoing(next)) timer = setTimeout(tick, 1500);
        } catch (e) {
          if (active) setError(e);
        }
      }
      kept?.().then((copy) => active && copy && setData((old) => old ?? copy), () => {});
      tick();
      return () => {
        active = false;
        clearTimeout(timer);
      };
      // `run` restarts the loop on demand.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load, keepGoing, kept, run, isOnline]),
  );
  const reload = useCallback(async () => {
    try {
      setData(await load());
    } catch {
      // The restarted loop below reports the problem.
    }
    setRun((n) => n + 1);
  }, [load]);
  return { data, error: error === null ? null : messageOf(error), problem: error, reload };
}
