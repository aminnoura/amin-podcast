import type { Episode } from './api';
import { plainText } from './sound';

export const SORTS = [
  { sort: 'newest', label: 'Newest' },
  { sort: 'oldest', label: 'Oldest' },
  { sort: 'title', label: 'Title' },
  { sort: 'longest', label: 'Longest' },
] as const;
export type Sort = (typeof SORTS)[number]['sort'];

const COMPARE: Record<Sort, (a: Episode, b: Episode) => number> = {
  newest: (a, b) => b.created - a.created,
  oldest: (a, b) => a.created - b.created,
  title: (a, b) => a.title.localeCompare(b.title, 'fa'),
  longest: (a, b) => (b.duration ?? 0) - (a.duration ?? 0),
};

/** Titles that contain the search text, whatever its vowel marks, case or Arabic letter forms. */
export function organise(episodes: Episode[], search: string, sort: Sort): Episode[] {
  const wanted = plainText(search);
  return episodes.filter((episode) => plainText(episode.title).includes(wanted)).sort(COMPARE[sort]);
}
