export const MARKS = [
  { mark: '\u064e', label: 'a', name: 'fatha' },
  { mark: '\u0650', label: 'e', name: 'kasra' },
  { mark: '\u064f', label: 'o', name: 'damma' },
  { mark: '\u0652', label: 'none', name: 'sukun' },
] as const;

const ANY_MARK = /[\u064b-\u0652\u0654\u0670]/;
const WORD = /([\u0621-\u063a\u0641-\u0652\u0654\u0670\u067e\u0686\u0698\u06a9\u06af\u06cc\u200c]+)/;

export const hasMarks = (text: string) => ANY_MARK.test(text);

/** Alternating text and Persian words: odd positions are always words. */
export const splitWords = (text: string) => text.split(WORD);

export type Letter = { base: string; marks: string };

export function toLetters(word: string): Letter[] {
  const letters: Letter[] = [];
  for (const char of word) {
    const last = letters.at(-1);
    if (ANY_MARK.test(char) && last) last.marks += char;
    else letters.push({ base: char, marks: '' });
  }
  return letters;
}

export const fromLetters = (letters: Letter[]) => letters.map((l) => l.base + l.marks).join('');

/** The dictionary stores a word on its own, so drop the ezafe that links it to the next one. */
export const withoutEzafe = (word: string) => word.replace(/[\u0650\u0654]+$/, '');
