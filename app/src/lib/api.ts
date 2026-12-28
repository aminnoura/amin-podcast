export type Voice = { id: string; label: string; scriptName: string; aliases: string[] };
export type Host = { name: string; voice: string; speed: number };
export type Volume = 'soft' | 'medium' | 'strong';
export type Sound = {
  style: 'calm' | 'lively';
  hosts: Host[];
  /** Ids of uploaded music. */
  intro: string | null;
  outro: string | null;
  background: string | null;
  background_volume: Volume;
};
export type Track = { id: string; name: string; seconds: number };
export type Status = 'queued' | 'running' | 'done' | 'failed';
export type Episode = {
  id: string;
  title: string;
  speed: number;
  status: Status;
  progress: number;
  duration: number | null;
  error: string | null;
  created: number;
  /** Goes up each time the audio is remade. */
  revision?: number;
  /** Missing or empty in older episodes. */
  sound?: Partial<Sound>;
};
export type FullEpisode = Episode & { script: string };
export type MarkingJob = { id: string; status: Status; progress: number; script: string | null; error: string | null };
export type Sentence = { line: number; text: string; start: number; end: number };
export type Chapter = { title: string; start: number };
/** When everything is said, in seconds. Empty for audio made before this was saved. */
export type Timeline = { sentences: Sentence[]; chapters: Chapter[] };
export type Version = { script: string; saved: number };
export type Dictionary = Record<string, string>;
export type Connection = { url: string; code: string };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** No answer from the server itself: no connection, a wrong address, or a proxy that can't reach it. */
export const isUnreachable = (error: unknown) => error instanceof ApiError && [0, 502, 503, 504].includes(error.status);

export function createApi({ url, code }: Connection, onReach: (reached: boolean) => void = () => {}) {
  const base = `${url.trim().replace(/\/+$/, '')}/api`;

  async function call<T>(path: string, method = 'GET', body?: unknown, seconds = 20): Promise<T> {
    if (!url) throw new ApiError('Add your server address in Settings.', 0);
    const isFile = body instanceof ArrayBuffer;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), seconds * 1000);
    let response: Response;
    try {
      response = await fetch(base + path, {
        method,
        signal: controller.signal,
        headers: {
          'X-Access-Code': encodeURIComponent(code) === code ? code : '',
          ...(body ? { 'Content-Type': isFile ? 'application/octet-stream' : 'application/json' } : {}),
        },
        body: isFile ? body : body ? JSON.stringify(body) : undefined,
      });
    } catch {
      onReach(false);
      throw new ApiError("Can't reach the server. Check the address in Settings.", 0);
    } finally {
      clearTimeout(timer);
    }
    if ([502, 503, 504].includes(response.status)) {
      onReach(false);
      throw new ApiError('The server is not available right now. Try again in a minute.', response.status);
    }
    if (response.status === 401) throw new ApiError('The access code is wrong. Check it in Settings.', 401);
    if (response.status === 204) {
      onReach(true);
      return undefined as T;
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = data?.detail;
      throw new ApiError(typeof detail === 'string' ? detail : `The server returned an error (${response.status}).`, response.status);
    }
    if (data === null) {
      onReach(false);
      throw new ApiError("That address isn't a podcast server.", 0);
    }
    onReach(true);
    return data as T;
  }

  return {
    health: () => call<{ ok: boolean }>('/health', 'GET', undefined, 8),
    voices: () => call<Voice[]>('/voices'),
    startMarking: (script: string, sound: Sound) => call<MarkingJob>('/diacritize', 'POST', { script, sound }),
    marking: (id: string) => call<MarkingJob>(`/diacritize/${id}`),
    dictionary: () => call<Dictionary>('/dictionary'),
    saveWord: (marked: string) => call<Dictionary>('/dictionary', 'PUT', { marked }),
    deleteWord: (word: string) => call<Dictionary>(`/dictionary/${encodeURIComponent(word)}`, 'DELETE'),
    episodes: () => call<Episode[]>('/episodes'),
    timeline: (id: string) => call<Timeline>(`/episodes/${id}/timeline`),
    rename: (id: string, title: string) => call<FullEpisode>(`/episodes/${id}`, 'PATCH', { title }),
    duplicate: (id: string) => call<FullEpisode>(`/episodes/${id}/duplicate`, 'POST'),
    episode: (id: string) => call<FullEpisode>(`/episodes/${id}`),
    /**
     * `marks`: they are already in the script, the server must add them, or there should be none.
     * The same `requestId` never makes a second episode.
     */
    createEpisode: (
      { title, script, speed, sound }: { title: string; script: string; speed: number; sound: Sound },
      marks: 'done' | 'server' | 'none' = 'done',
      requestId?: string,
    ) =>
      call<FullEpisode>('/episodes', 'POST', {
        title, script, speed, sound, marked: marks !== 'server', auto_marks: marks !== 'none', request_id: requestId ?? null,
      }),
    updateEpisode: (id: string, changes: { script: string; speed: number; sound: Sound }) =>
      call<FullEpisode>(`/episodes/${id}`, 'PUT', changes),
    music: () => call<Track[]>('/music'),
    addMusic: (name: string, data: ArrayBuffer) => call<Track>(`/music?name=${encodeURIComponent(name)}`, 'POST', data, 180),
    deleteMusic: (id: string) => call<void>(`/music/${id}`, 'DELETE'),
    versions: (id: string) => call<Version[]>(`/episodes/${id}/versions`),
    importScript: (data: ArrayBuffer) => call<{ script: string }>('/import', 'POST', data),
    /** Returns a link that works for ten minutes. */
    preview: async (script: string, speed: number, sound: Sound) => {
      if (script.length > 2_000) throw new ApiError('This line is too long to play on its own.', 0);
      const { id } = await call<{ id: string }>('/preview', 'POST', { script, speed, sound }, 300);
      return `${base}/previews/${id}/audio`;
    },
    retry: (id: string) => call<FullEpisode>(`/episodes/${id}/retry`, 'POST'),
    deleteEpisode: (id: string) => call<void>(`/episodes/${id}`, 'DELETE'),
    // The revision keeps players from replaying a cached older version.
    audioUrl: (episode: Episode) => `${base}/episodes/${episode.id}/audio?v=${episode.revision ?? 0}`,
  };
}

export type Api = ReturnType<typeof createApi>;
