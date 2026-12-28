import type { Timeline } from './api';
import { stripMarks } from './script';

function stamp(seconds: number) {
  const ms = Math.round(seconds * 1000);
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
}

/** Subtitles in the SRT format, without vowel marks, as people read Persian. */
export const toSrt = ({ sentences }: Timeline) =>
  sentences.map(({ start, end, text }, i) => `${i + 1}\n${stamp(start)} --> ${stamp(end)}\n${stripMarks(text)}\n`).join('\n');
