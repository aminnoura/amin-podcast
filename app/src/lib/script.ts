import type { Voice } from './api';
import { splitWords } from './marks';
import { plainText } from './sound';

const MARK = '[\\u064b-\\u0652\\u0654\\u0670]';
const LETTER = '[\\u0621-\\u063a\\u0641-\\u0652\\u0654\\u0670\\u067e\\u0686\\u0698\\u06a9\\u06af\\u06cc]';
const ANY_MARK = new RegExp(MARK, 'g');
export const PAUSE = /(\[\s*(?:مکث|pause)\s*[\d۰-۹٠-٩.٫/]*\s*\])/i;
const LABEL = /^\s*([^:：[\]]{1,60}?)\s*[:：]\s*/;

/** A line like "# عنوان" starts a chapter. It is shown, not read aloud. */
const CHAPTER = /^\s*#+\s*([^\s#].*?)\s*$/;

export const CHAPTER_TAG = '# عنوان فصل';
export const PAUSES = [0.3, 0.5, 1, 2, 3, 5, 10];
export const pauseTag = (seconds: number) => `[مکث ${seconds.toLocaleString('fa-IR')}]`;

export type Line = {
  /** The host name with its colon, or the whole chapter line, as written. '' when the line has neither. */
  label: string;
  text: string;
  voice?: Voice;
  chapter?: string;
};

export const stripMarks = (text: string) => text.replace(ANY_MARK, '');

/** Lines without a host name belong to the host before them, as on the server. */
export function parseLines(script: string, hosts: Voice[]): Line[] {
  let voice = hosts.at(0);
  return script.split('\n').map((raw) => {
    const chapter = CHAPTER.exec(raw)?.[1];
    if (chapter) return { label: raw, text: '', voice, chapter };
    const match = LABEL.exec(raw);
    const named = match && hosts.find((v) => v.aliases.includes(plainText(match[1])));
    if (!match || !named) return { label: '', text: raw, voice };
    voice = named;
    return { label: match[0], text: raw.slice(match[0].length), voice };
  });
}

export const joinLines = (lines: Line[]) => lines.map((line) => line.label + line.text).join('\n');

/** Only this line changes host: a following line that relied on its name gets its own. */
export function setHost(lines: Line[], index: number, voice: Voice): Line[] {
  const next = lines.findIndex((line, i) => i > index && !line.chapter && (line.label || line.text.trim()));
  return lines.map((line, i) => {
    if (i === index) return { ...line, label: `${voice.scriptName}: `, voice };
    if (i === next && !line.label && line.voice) return { ...line, label: `${line.voice.scriptName}: ` };
    return line;
  });
}

export type Part = { kind: 'word' | 'pause' | 'other'; text: string };

export const splitParts = (text: string): Part[] =>
  text
    .split(PAUSE)
    .flatMap((piece, i): Part[] =>
      i % 2
        ? [{ kind: 'pause', text: piece }]
        : splitWords(piece).map((part, j) => ({ kind: j % 2 ? 'word' : 'other', text: part })),
    )
    .filter((part) => part.text);

export const joinParts = (parts: Part[]) => parts.map((part) => part.text).join('');

/** Puts a pause after a word and any punctuation that belongs to it. */
export function addPauseAfter(parts: Part[], index: number, seconds: number): Part[] {
  const after = parts[index + 1]?.kind === 'other' ? parts[index + 1].text : '';
  const punctuation = /^[^\s\w]*/.exec(after)?.[0] ?? '';
  const rest = after.slice(punctuation.length);
  return [
    ...parts.slice(0, index + 1),
    { kind: 'other', text: `${punctuation} ` },
    { kind: 'pause', text: pauseTag(seconds) },
    { kind: 'other', text: rest || (index + 1 < parts.length ? ' ' : '') },
    ...parts.slice(index + (after ? 2 : 1)),
  ];
}

/** Typed at the cursor, with a space on each side where one is missing. */
export function insertAt(text: string, position: number, tag: string) {
  const [before, after] = [text.slice(0, position), text.slice(position)];
  return before + (/\S$/.test(before) ? ' ' : '') + tag + (/^\s/.test(after) ? '' : ' ') + after;
}

const SAME: Record<string, string> = { ي: 'یيى', ى: 'یيى', ی: 'یيى', ك: 'کك', ک: 'کك' };

/** Whole words. Typed without vowel marks, it finds the words with any marks. */
function finder(find: string): RegExp | null {
  const wanted = find.trim();
  if (!stripMarks(wanted)) return null;
  const exact = wanted !== stripMarks(wanted);
  const pattern = [...wanted]
    .map((char) => {
      if (/\s/.test(char)) return '\\s+';
      const letter = SAME[char] ? `[${SAME[char]}]` : char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return exact ? letter : `${letter}${MARK}*`;
    })
    .join('');
  return new RegExp(`(?<!${LETTER})${pattern}(?!${LETTER})`, 'g');
}

/** Host names and pauses are left alone. */
export function replaceAll(script: string, hosts: Voice[], find: string, replacement: string) {
  const pattern = finder(find);
  let count = 0;
  if (!pattern) return { script, count };
  const lines = parseLines(script, hosts).map((line) => ({
    ...line,
    text: line.text
      .split(PAUSE)
      .map((piece, i) =>
        i % 2
          ? piece
          : piece.replace(pattern, (match) => {
              count += 1;
              // Keep the ezafe that links the old word to the next one.
              const ezafe = find.trim() === stripMarks(find.trim()) ? (/[\u0650\u0654]$/.exec(match)?.[0] ?? '') : '';
              return replacement && !/[\u064b-\u0652\u0654]$/.test(replacement) ? replacement + ezafe : replacement;
            }),
      )
      .join(''),
  }));
  return { script: joinLines(lines), count };
}
