/** Everything kept on this device, so it is there without a connection. */
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Connection, Episode, Sound, Voice } from './api';
import { DEFAULT_SOUND } from './sound';
import { createStore, loadStores } from './store';

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

export type Settings = {
  theme: 'system' | 'light' | 'dark';
  /** Size of script text. */
  textScale: number;
  /** Seconds the player jumps. */
  skip: number;
  /** Episodes made after this moment (in seconds) are downloaded. Null: only when asked. */
  downloadSince: number | null;
};
export const settings = createStore<Settings>({ theme: 'system', textScale: 1, skip: 15, downloadSince: null }, 'settings');
export const change = (next: Partial<Settings>) => settings.set((old) => ({ ...old, ...next }));

export const connection = createStore<Connection | null>(null, 'connection');
export const voicesSeen = createStore<Voice[]>([], 'voices');
/** False after a request that did not reach the server. */
export const online = createStore(true);

/** `gone`: deleted from the server, but still downloaded here. */
export type LocalEpisode = Episode & { gone?: boolean };
export const library = createStore<LocalEpisode[] | null>(null, 'library');
/** The revision of each script and timeline kept as a file. */
export const copies = createStore<Record<string, number>>({}, 'copies');
export type Download = { revision: number; bytes: number };
export const downloads = createStore<Record<string, Download>>({}, 'downloads');
/** Removed by hand, so automatic downloads leave them alone. */
export const unwanted = createStore<string[]>([], 'unwanted');

export const favourites = createStore<string[]>([], 'favourites');
export const toggleFavourite = (id: string) =>
  favourites.set((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]));

export type Heard = { at: number; when: number; done: boolean };
export const heard = createStore<Record<string, Heard>>({}, 'heard');
export const setHeard = (id: string, at: number, done?: boolean) =>
  heard.set((old) => ({ ...old, [id]: { at, when: Date.now(), done: done ?? old[id]?.done ?? false } }));

export type Bookmark = { id: string; at: number; note: string };
export const bookmarks = createStore<Record<string, Bookmark[]>>({}, 'bookmarks');
export const setBookmarks = (id: string, edit: (old: Bookmark[]) => Bookmark[]) =>
  bookmarks.set((old) => ({ ...old, [id]: edit(old[id] ?? []).sort((a, b) => a.at - b.at) }));

/** Seconds listened, by local day such as 2026-12-28. */
export const listening = createStore<Record<string, number>>({}, 'listening');
export const dayOf = (date: Date) =>
  [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
export function addListening(seconds: number) {
  const day = dayOf(new Date());
  listening.set((old) => ({ ...old, [day]: (old[day] ?? 0) + seconds }));
}

export type Draft = { id: string; title: string; script: string; speed: number; sound: Sound; updated: number };
export const drafts = createStore<Draft[]>([], 'drafts');
/** Hosts, music and speed stay for the next episode. */
const usual = createStore<{ speed: number; sound: Sound }>({ speed: 1, sound: DEFAULT_SOUND }, 'usual');
export const isBlank = (draft: Draft) => !draft.title.trim() && !draft.script.trim();

export function newDraft(from: Partial<Draft> = {}): string {
  const draft: Draft = { title: '', script: '', ...usual.get(), ...from, id: newId(), updated: Date.now() };
  drafts.set((old) => [draft, ...old.filter((d) => !isBlank(d))]);
  return draft.id;
}
export function editDraft(id: string, next: Partial<Draft>) {
  drafts.set((old) => old.map((d) => (d.id === id ? { ...d, ...next, updated: Date.now() } : d)));
  if (next.sound || next.speed) usual.set((old) => ({ speed: next.speed ?? old.speed, sound: next.sound ?? old.sound }));
}
export const deleteDraft = (id: string) => drafts.set((old) => old.filter((d) => d.id !== id));

export type Template = { id: string; name: string; script: string };
export const templates = createStore<Template[]>([], 'templates');

type Work = { title: string; script: string; speed: number; sound: Sound };
export type Waiting = Work & { id: string; added: number; error: string | null } & (
    | { kind: 'create'; marks: boolean }
    /** `revision`: the one that was edited. Null sends it whatever is on the server. */
    | { kind: 'update'; episode: string; revision: number | null }
  );
/** Work to send when the server can be reached. */
export const outbox = createStore<Waiting[]>([], 'outbox');

export function forget(id: string) {
  const without = <T,>(old: Record<string, T>) => {
    const { [id]: _, ...rest } = old;
    return rest;
  };
  library.set((old) => old && old.filter((e) => e.id !== id));
  heard.set(without);
  bookmarks.set(without);
  favourites.set((old) => old.filter((x) => x !== id));
  unwanted.set((old) => old.filter((x) => x !== id));
  outbox.set((old) => old.filter((x) => x.kind === 'create' || x.episode !== id));
}

/** Loads the stores and takes over what earlier versions of the app saved. */
export async function loadDevice() {
  await loadStores();
  try {
    const keys = await AsyncStorage.getAllKeys();
    const old = keys.filter((key) => key === 'draft' || key.startsWith('position:'));
    for (const [key, text] of await AsyncStorage.multiGet(old)) {
      const value = JSON.parse(text ?? 'null');
      if (key === 'draft') {
        if (value?.sound) usual.set({ speed: value.speed ?? 1, sound: value.sound });
        if (value?.script?.trim() || value?.title?.trim()) newDraft(value);
      } else if (value > 0) {
        setHeard(key.slice('position:'.length), value);
      }
    }
    await AsyncStorage.multiRemove(old);
  } catch {
    // Only an old position or draft is lost.
  }
}
