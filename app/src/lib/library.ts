/** Keeps this device and the server the same, whenever there is a connection. */
import { ApiError, isUnreachable, type Api, type Episode, type FullEpisode, type Timeline } from './api';
import {
  copies, downloads, forget, library, outbox, settings, unwanted, type LocalEpisode, type Waiting,
} from './device';
import { audioAddress, canKeepFiles, readText, removeFile, saveAudio, saveText } from './files';
import { messageOf } from './format';
import { createStore } from './store';

const audioName = (id: string, revision: number) => `${id}-${revision}.mp3`;
const textName = (id: string) => `${id}.json`;
const revisionOf = (episode: Episode) => episode.revision ?? 0;

/** Loads the list. An episode that left the server stays here while it is downloaded. */
export async function refreshLibrary(api: Api): Promise<LocalEpisode[]> {
  const found = await api.episodes();
  const ids = new Set(found.map((e) => e.id));
  const gone = (library.get() ?? []).filter((e) => !ids.has(e.id) && downloads.get()[e.id]).map((e) => ({ ...e, gone: true }));
  const next = [...found, ...gone];
  if (JSON.stringify(next) !== JSON.stringify(library.get())) library.set(next);
  keepCopies(api);
  return next;
}

export type Copy = { episode: FullEpisode; timeline: Timeline };
export async function readCopy(id: string): Promise<Copy | null> {
  try {
    return JSON.parse((await readText(textName(id))) ?? 'null');
  } catch {
    return null;
  }
}

let copying = false;
/** Saves scripts and timelines that are new or changed, and automatic downloads. */
async function keepCopies(api: Api) {
  if (copying || !canKeepFiles()) return;
  copying = true;
  try {
    for (const episode of library.get() ?? []) {
      if (episode.status !== 'done' || episode.gone) continue;
      const { id } = episode;
      const revision = revisionOf(episode);
      if (copies.get()[id] !== revision) {
        const [full, timeline] = await Promise.all([api.episode(id), api.timeline(id)]);
        if (full.status !== 'done') continue;
        await saveText(textName(id), JSON.stringify({ episode: full, timeline } satisfies Copy));
        copies.set((old) => ({ ...old, [id]: revisionOf(full) }));
      }
      const kept = downloads.get()[id];
      const { downloadSince } = settings.get();
      const wanted = kept
        ? kept.revision !== revision
        : downloadSince !== null && episode.created >= downloadSince && !unwanted.get().includes(id);
      if (wanted) await download(api, episode);
    }
  } catch {
    // The next refresh continues here.
  } finally {
    copying = false;
  }
}

/** What each episode's download is doing now: 'busy', or why it failed. */
export const activity = createStore<Record<string, string>>({});
const setActivity = (id: string, state: string | null) =>
  activity.set((old) => {
    const { [id]: _, ...rest } = old;
    return state === null ? rest : { ...rest, [id]: state };
  });

export async function download(api: Api, episode: Episode) {
  const { id } = episode;
  if (activity.get()[id] === 'busy') return;
  setActivity(id, 'busy');
  try {
    const before = downloads.get()[id];
    const revision = revisionOf(episode);
    const bytes = await saveAudio(audioName(id, revision), api.audioUrl(episode));
    downloads.set((old) => ({ ...old, [id]: { revision, bytes } }));
    unwanted.set((old) => (old.includes(id) ? old.filter((x) => x !== id) : old));
    if (before && before.revision !== revision) await removeFile(audioName(id, before.revision));
    setActivity(id, null);
  } catch (e) {
    setActivity(id, e instanceof TypeError ? 'The audio could not be downloaded. Check your connection.' : messageOf(e));
  }
}

export async function removeDownload(id: string) {
  const kept = downloads.get()[id];
  downloads.set((old) => {
    const { [id]: _, ...rest } = old;
    return rest;
  });
  unwanted.set((old) => (old.includes(id) ? old : [...old, id]));
  setActivity(id, null);
  if (kept) await removeFile(audioName(id, kept.revision));
  // It was only here because of the download.
  if (library.get()?.find((e) => e.id === id)?.gone) await forgetEpisode(id);
}

/** Everything this device has about an episode. */
export async function forgetEpisode(id: string) {
  const kept = downloads.get()[id];
  downloads.set(({ [id]: _, ...rest }) => rest);
  copies.set(({ [id]: _, ...rest }) => rest);
  forget(id);
  await removeFile(textName(id));
  if (kept) await removeFile(audioName(id, kept.revision));
}

/** The downloaded audio of this version of an episode, or null. */
export async function localAudio(episode: Episode): Promise<string | null> {
  const kept = downloads.get()[episode.id];
  if (!kept || kept.revision !== revisionOf(episode)) return null;
  return audioAddress(audioName(episode.id, kept.revision)).catch(() => null);
}

let sending = false;
/** Sends waiting work, oldest first. Stops at the first sign that the server can't take more. */
export async function sendWaiting(api: Api) {
  if (sending) return;
  sending = true;
  try {
    for (const { id } of outbox.get()) {
      const item = outbox.get().find((x) => x.id === id);
      if (!item || item.error) continue;
      try {
        await send(api, item);
        outbox.set((old) => old.filter((x) => x.id !== id));
      } catch (e) {
        // Out of reach, a wrong code, still making the audio, or too busy: later.
        if (isUnreachable(e) || (e instanceof ApiError && [401, 409, 429].includes(e.status))) break;
        outbox.set((old) => old.map((x) => (x.id === id ? { ...x, error: messageOf(e) } : x)));
      }
    }
  } finally {
    sending = false;
  }
}

async function send(api: Api, item: Waiting) {
  const { title, script, speed, sound } = item;
  if (item.kind === 'create') {
    // The id keeps a request that was cut off from making the episode twice.
    await api.createEpisode({ title, script, speed, sound }, item.marks ? 'server' : 'none', item.id);
    return;
  }
  if (item.revision !== null) {
    const now = await api.episode(item.episode);
    const alreadySent = now.script === script && now.speed === speed && revisionOf(now) === item.revision + 1;
    if (alreadySent) return;
    if (revisionOf(now) !== item.revision) throw new Error('This episode was changed somewhere else after you edited it.');
  }
  await api.updateEpisode(item.episode, { script, speed, sound });
}
