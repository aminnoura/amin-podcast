import { downloads, favourites, heard, type Heard, type LocalEpisode } from './device';
import { plainText } from './sound';

export const SORTS = [
  { sort: 'newest', label: 'Newest' },
  { sort: 'oldest', label: 'Oldest' },
  { sort: 'title', label: 'Title' },
  { sort: 'longest', label: 'Longest' },
] as const;
export type Sort = (typeof SORTS)[number]['sort'];

export const FILTERS = [
  { filter: 'all', label: 'All' },
  { filter: 'started', label: 'In progress' },
  { filter: 'unplayed', label: 'Unplayed' },
  { filter: 'favourites', label: 'Favourites' },
  { filter: 'downloaded', label: 'Downloaded' },
] as const;
export type Filter = (typeof FILTERS)[number]['filter'];

const COMPARE: Record<Sort, (a: LocalEpisode, b: LocalEpisode) => number> = {
  newest: (a, b) => b.created - a.created,
  oldest: (a, b) => a.created - b.created,
  title: (a, b) => a.title.localeCompare(b.title, 'fa'),
  longest: (a, b) => (b.duration ?? 0) - (a.duration ?? 0),
};

/** Started and not finished. The first seconds don't count. */
export const isStarted = (state: Heard | undefined) => Boolean(state && state.at > 3);

function fits(episode: LocalEpisode, filter: Filter) {
  const state = heard.get()[episode.id];
  switch (filter) {
    case 'all':
      return true;
    case 'started':
      return isStarted(state);
    case 'unplayed':
      return !state?.done && !isStarted(state);
    case 'favourites':
      return favourites.get().includes(episode.id);
    case 'downloaded':
      return Boolean(downloads.get()[episode.id]);
  }
}

export type Found = { episode: LocalEpisode; excerpt: string | null };

/** The part of a text around the first match, or null. */
function excerptOf(text: string | undefined, wanted: string): string | null {
  const at = text?.indexOf(wanted) ?? -1;
  if (!text || at < 0) return null;
  const start = at < 25 ? 0 : text.lastIndexOf(' ', at - 20) + 1;
  return `${start ? '…' : ''}${text.slice(start, at + wanted.length + 60)}…`;
}

/**
 * Titles and scripts that contain the search text, whatever its vowel marks, case or Arabic letter forms.
 * `texts` has the scripts on this device, as `plainText` writes them.
 */
export function organise(episodes: LocalEpisode[], search: string, sort: Sort, filter: Filter, texts: Record<string, string>): Found[] {
  const wanted = plainText(search);
  return episodes
    .filter((episode) => fits(episode, filter))
    .sort(COMPARE[sort])
    .flatMap((episode): Found[] => {
      if (!wanted || plainText(episode.title).includes(wanted)) return [{ episode, excerpt: null }];
      const excerpt = excerptOf(texts[episode.id], wanted);
      return excerpt ? [{ episode, excerpt }] : [];
    });
}
