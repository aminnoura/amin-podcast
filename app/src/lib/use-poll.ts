import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { messageOf } from './format';

/** Loads on focus, then again every 1.5 s for as long as `keepGoing` says so. */
export function usePoll<T>(load: () => Promise<T>, keepGoing: (data: T) => boolean) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState(0);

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
          if (active) setError(messageOf(e));
        }
      }
      tick();
      return () => {
        active = false;
        clearTimeout(timer);
      };
      // `run` restarts the loop on demand.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load, keepGoing, run]),
  );
  const reload = useCallback(async () => {
    try {
      setData(await load());
    } catch {
      // The restarted loop below reports the problem.
    }
    setRun((n) => n + 1);
  }, [load]);
  return { data, error, reload };
}
