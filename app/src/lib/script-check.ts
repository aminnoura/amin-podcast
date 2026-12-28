import type { Sound, Voice } from './api';
import { PAUSE, parseLines, stripMarks } from './script';
import { settingsOf } from './sound';

export const MAX_SCRIPT = 20_000;
/** Words in a minute at normal speed, measured with 93 words of ordinary text. */
const WORDS_PER_MINUTE: Record<string, number> = { reza_ibrahim: 104, amir: 152, ganji: 136 };
const OTHER_VOICES = 130;
const MAX_PAUSE = 10; // as on the server

const wordsIn = (text: string) => text.split(PAUSE).filter((_, i) => i % 2 === 0).join(' ').match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}\u200c]*/gu) ?? [];
const DIGITS = '۰۱۲۳۴۵۶۷۸۹';
function secondsOf(tag: string) {
  const plain = tag.replace(/[۰-۹]/g, (d) => String(DIGITS.indexOf(d))).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[٫/]/, '.');
  return Number(/\d*\.?\d+/.exec(plain)?.[0] ?? 1);
}

export type ScriptStats = { words: number; seconds: number; hosts: { name: string; share: number }[] };

/** How long a script is, before any audio is made. */
export function statsOf(script: string, hosts: Voice[], speed: number, sound: Sound): ScriptStats {
  const byHost = new Map<string, number>();
  let words = 0;
  let seconds = 0;
  for (const { text, voice } of parseLines(script, hosts)) {
    const count = wordsIn(text).length;
    words += count;
    const host = voice && settingsOf(voice, sound);
    seconds += (count * 60) / ((WORDS_PER_MINUTE[host?.voice ?? ''] ?? OTHER_VOICES) * speed * (host?.speed ?? 1));
    for (const [i, tag] of text.split(PAUSE).entries()) if (i % 2) seconds += Math.min(MAX_PAUSE, secondsOf(tag));
    if (voice && count) byHost.set(voice.label, (byHost.get(voice.label) ?? 0) + count);
  }
  return { words, seconds, hosts: [...byHost].map(([name, count]) => ({ name, share: count / words })) };
}

export type Problem = { line: number; text: string };

/** Likely mistakes, found without the server. Lines count from 1. */
export function problemsOf(script: string, hosts: Voice[]): Problem[] {
  const problems: Problem[] = [];
  const lines = parseLines(script, hosts);
  lines.forEach((line, i) => {
    const add = (text: string) => problems.push({ line: i + 1, text });
    if (line.chapter) {
      const next = lines.slice(i + 1).find((other) => other.chapter || other.text.trim());
      if (!next || next.chapter) add(`Nothing is said in the chapter “${line.chapter}”.`);
      return;
    }
    if (line.label && !line.text.trim()) add(`${line.voice?.label} has nothing to say here.`);
    const unknown = line.label ? null : /^\s*([\p{L}\p{M}\u200c]+(?: [\p{L}\p{M}\u200c]+)?)\s*[:：]/u.exec(line.text)?.[1];
    if (unknown && hosts.length) add(`“${unknown}” is not a host, so the name is read aloud. Add the host or remove the colon.`);
    const pieces = line.text.split(PAUSE);
    if (pieces.some((tag, j) => j % 2 && secondsOf(tag) > MAX_PAUSE)) add(`A pause can be at most ${MAX_PAUSE} seconds.`);
    const rest = pieces.filter((_, j) => j % 2 === 0).join(' ');
    if (/[[\]]/.test(rest)) add('Square brackets are only for pauses, such as [مکث ۲].');
    const twice = /(?<![\p{L}\p{M}\u200c])([\p{L}\u200c]{2,}) \1(?![\p{L}\p{M}\u200c])/u.exec(stripMarks(rest))?.[1];
    if (twice) add(`“${twice}” is written twice in a row.`);
  });
  if (script.length > MAX_SCRIPT * 0.95) {
    problems.push({ line: lines.length, text: `The script is almost at the limit of ${MAX_SCRIPT.toLocaleString()} characters.` });
  }
  return problems;
}
