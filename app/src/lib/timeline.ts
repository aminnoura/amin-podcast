import type { Chapter, Sentence, Timeline } from './api';

export const NO_TIMELINE: Timeline = { sentences: [], chapters: [] };

/** The last item that has started, or -1. */
export function currentIndex(items: { start: number }[], position: number): number {
  let found = -1;
  // A seek can land a hair before its target.
  while (found + 1 < items.length && items[found + 1].start <= position + 0.05) found += 1;
  return found;
}

export function chapterEnd(chapters: Chapter[], position: number, total: number): number {
  return chapters[currentIndex(chapters, position) + 1]?.start ?? total;
}

export type Block = { chapters: Chapter[]; first: number; sentences: Sentence[] };

/** Sentences of one script line together, under the chapters that start there. */
export function blocksOf({ sentences, chapters }: Timeline): Block[] {
  const blocks: Block[] = [];
  let used = 0;
  sentences.forEach((sentence, i) => {
    const last = blocks.at(-1);
    if (last && last.sentences[0].line === sentence.line) {
      last.sentences.push(sentence);
      return;
    }
    const from = used;
    while (used < chapters.length && chapters[used].start <= sentence.start) used += 1;
    blocks.push({ chapters: chapters.slice(from, used), first: i, sentences: [sentence] });
  });
  return blocks;
}

export type Section = { start: number; end: number };

/** The sentence or chapter that is being said. */
export function sectionAt(kind: 'sentence' | 'chapter', { sentences, chapters }: Timeline, position: number, total: number): Section {
  if (kind === 'sentence') return sentences[Math.max(0, currentIndex(sentences, position))] ?? { start: 0, end: total };
  return { start: chapters[currentIndex(chapters, position)]?.start ?? 0, end: chapterEnd(chapters, position, total) };
}
