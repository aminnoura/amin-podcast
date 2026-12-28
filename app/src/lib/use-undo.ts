import { useEffect, useRef, useState } from 'react';

const PAUSE = 700; // ms: typing without a longer pause is one step
const MAX_STEPS = 100;

/** Undo and redo for a text that is stored elsewhere. Each is null when there is nothing to do. */
export function useUndo(value: string, onChange: (value: string) => void) {
  const [steps, setSteps] = useState({ list: [value], at: 0 });
  const changed = useRef(0);

  useEffect(() => {
    const now = Date.now();
    const quick = now - changed.current < PAUSE;
    setSteps(({ list, at }) => {
      if (list[at] === value) return { list, at };
      changed.current = now;
      // The first step stays, so that one undo brings back what was there before typing.
      const kept = list.slice(0, quick && at > 0 ? at : at + 1);
      const next = [...kept, value].slice(-MAX_STEPS);
      return { list: next, at: next.length - 1 };
    });
  }, [value]);

  const go = (at: number) => () => {
    changed.current = 0;
    setSteps((old) => ({ ...old, at }));
    onChange(steps.list[at]);
  };
  return {
    undo: steps.at > 0 ? go(steps.at - 1) : null,
    redo: steps.at < steps.list.length - 1 ? go(steps.at + 1) : null,
  };
}
