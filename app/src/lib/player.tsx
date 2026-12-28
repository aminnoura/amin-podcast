import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

import type { Timeline } from './api';
import { addListening, heard, setHeard } from './device';
import { prepareAudio, release, takeOver } from './now-playing';
import { createStore } from './store';
import { NO_TIMELINE, chapterEnd, sectionAt } from './timeline';

const SAVE_EVERY = 5; // seconds of audio

export type Track = { id: string; revision: number; title: string; url: string; duration: number; timeline: Timeline };
export type Sleep = { kind: 'time'; until: number; minutes: number } | { kind: 'chapter'; at: number };
export type Repeat = { kind: 'episode' } | { kind: 'chapter' | 'sentence'; start: number; end: number };
type Status = { playing: boolean; loaded: boolean; position: number; total: number; error: boolean };
type Engine = { play: () => void; pause: () => void; seek: (seconds: number) => Promise<void> };

const rates = createStore(1, 'rate');
/** Apart from the rest, because it changes several times a second. */
const status = createStore<Status>({ playing: false, loaded: false, position: 0, total: 0, error: false });
export const usePlayerStatus = status.use;

type Player = {
  track: Track | null;
  rate: number;
  sleep: Sleep | null;
  repeat: Repeat | null;
  /** Starts an episode, or goes on with it, from where this device stopped. */
  play: (track: Track, at?: number) => void;
  pause: () => void;
  seek: (seconds: number) => void;
  setRate: (rate: number) => void;
  setSleep: (sleep: Sleep | null) => void;
  setRepeat: (kind: Repeat['kind'] | null) => void;
  /** The text and chapters may arrive after the audio has started. */
  setTimeline: (id: string, timeline: Timeline) => void;
  close: () => void;
};
const Context = createContext<Player | null>(null);

/** Where an episode goes on. At the very end, it starts again. */
export function resumeAt(id: string, duration: number) {
  const at = heard.get()[id]?.at ?? 0;
  return at < duration - 1 ? at : 0;
}

/** One player for the whole app, so audio goes on while you look at other screens. */
export function PlayerProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<{ track: Track; from: number; key: number } | null>(null);
  const [sleep, setSleep] = useState<Sleep | null>(null);
  const [repeat, setRepeatState] = useState<Repeat | null>(null);
  const rate = rates.use();
  const engineRef = useRef<Engine | null>(null);
  const track = current?.track ?? null;

  const seek = useCallback(
    (seconds: number) => {
      if (!track) return;
      const { total } = status.get();
      const target = Math.max(0, Math.min(total, seconds));
      setSleep((old) => (old?.kind === 'chapter' ? { kind: 'chapter', at: chapterEnd(track.timeline.chapters, target, total) } : old));
      setRepeatState((old) => (!old || old.kind === 'episode' ? old : { kind: old.kind, ...sectionAt(old.kind, track.timeline, target, total) }));
      setHeard(track.id, target);
      engineRef.current?.seek(target);
    },
    [track],
  );
  const play = useCallback(
    (next: Track, at?: number) => {
      if (track?.id === next.id && track.revision === next.revision && !status.get().error) {
        // A timer that ran out while paused must not stop the audio straight away.
        setSleep((old) => (old?.kind === 'time' && Date.now() >= old.until ? null : old));
        const { position, total } = status.get();
        if (at !== undefined) seek(at);
        else if (total - position < 0.3) seek(0);
        engineRef.current?.play();
        return;
      }
      const from = at ?? resumeAt(next.id, next.duration);
      if (track?.id !== next.id) {
        setSleep(null);
        setRepeatState(null);
      }
      status.set({ playing: false, loaded: false, position: from, total: next.duration, error: false });
      setCurrent((old) => ({ track: next, from, key: (old?.key ?? 0) + 1 }));
    },
    [track, seek],
  );
  const setRepeat = useCallback(
    (kind: Repeat['kind'] | null) => {
      const { position, total } = status.get();
      setRepeatState(!kind || kind === 'episode' ? kind && { kind } : { kind, ...sectionAt(kind, track?.timeline ?? NO_TIMELINE, position, total) });
    },
    [track],
  );
  const value = useMemo(
    (): Player => ({
      track, rate, sleep, repeat, play, seek, setSleep, setRepeat,
      pause: () => engineRef.current?.pause(),
      setRate: rates.set,
      setTimeline: (id, timeline) => setCurrent((old) => (old?.track.id === id ? { ...old, track: { ...old.track, timeline } } : old)),
      close: () => {
        setCurrent(null);
        setSleep(null);
        setRepeatState(null);
      },
    }),
    [track, rate, sleep, repeat, play, seek, setRepeat],
  );
  return (
    <Context value={value}>
      {children}
      {current && (
        <Audio
          key={current.key}
          track={current.track}
          from={current.from}
          rate={rate}
          sleep={sleep}
          repeat={repeat}
          onSleep={() => setSleep(null)}
          engineRef={engineRef}
        />
      )}
    </Context>
  );
}

export function usePlayer() {
  const player = use(Context);
  if (!player) throw new Error('PlayerProvider is missing');
  return player;
}

type AudioProps = {
  track: Track;
  from: number;
  rate: number;
  sleep: Sleep | null;
  repeat: Repeat | null;
  onSleep: () => void;
  engineRef: { current: Engine | null };
};

/** Shows nothing. Each episode gets a new one, so nothing of the last episode is left. */
function Audio({ track, from, rate, sleep, repeat, onSleep, engineRef }: AudioProps) {
  const { id, title, duration } = track;
  const player = useAudioPlayer(track.url, { updateInterval: 250 });
  const now = useAudioPlayerStatus(player);
  const started = useRef(false);
  const saved = useRef(from);
  const last = useRef<number | null>(null);
  const listened = useRef(0);

  const saveListening = useCallback(() => {
    if (listened.current > 0) addListening(listened.current);
    listened.current = 0;
  }, []);
  const pause = useCallback(() => {
    try {
      player.pause();
    } catch {
      // Already gone.
    }
  }, [player]);
  const play = useCallback(() => {
    takeOver(pause);
    player.play();
    player.setActiveForLockScreen(
      true,
      { title: title || 'Untitled', artist: 'Amin Podcast' },
      { showSeekForward: true, showSeekBackward: true },
    );
  }, [player, pause, title]);

  useEffect(() => {
    prepareAudio();
    return () => {
      release(pause);
      saveListening();
      status.set((old) => ({ ...old, playing: false, loaded: false }));
    };
  }, [pause, saveListening]);

  useEffect(() => {
    engineRef.current = {
      play,
      pause,
      seek: async (seconds) => {
        last.current = null;
        saved.current = seconds;
        status.set((old) => ({ ...old, position: seconds }));
        await player.seekTo(seconds).catch(() => status.set((old) => ({ ...old, error: true })));
      },
    };
    return () => {
      engineRef.current = null;
    };
  }, [engineRef, player, play, pause]);

  // Browsers allow sound only straight after a tap. Phones can seek only once the audio is loaded.
  useEffect(() => {
    if (started.current || (Platform.OS !== 'web' && !now.isLoaded)) return;
    started.current = true;
    if (from > 0) player.seekTo(from).catch(() => {});
    play();
  }, [player, play, from, now.isLoaded]);

  useEffect(() => {
    // Loading resets the speed. "high" keeps the voice at its own pitch.
    if (now.isLoaded) player.setPlaybackRate(rate, 'high');
  }, [player, now.isLoaded, rate]);

  useEffect(() => {
    if (!started.current) return;
    const total = now.duration > 0 && Number.isFinite(now.duration) ? now.duration : duration;
    status.set((old) => ({
      playing: now.playing,
      loaded: now.isLoaded,
      // Before it is loaded, the player reports zero.
      position: now.isLoaded ? Math.min(now.currentTime, total) : old.position,
      total,
      error: Boolean(now.error),
    }));
  }, [now, duration]);

  // Runs with the screen off too, where a timer could be late.
  useEffect(() => {
    const updates = player.addListener('playbackStatusUpdate', (next) => {
      const { currentTime } = next;
      if (next.didJustFinish) {
        saveListening();
        last.current = null;
        if (repeat) {
          player.seekTo(repeat.kind === 'episode' ? 0 : repeat.start).catch(() => {});
          player.play();
          return;
        }
        setHeard(id, 0, true);
        onSleep();
        return;
      }
      const step = last.current === null ? 0 : currentTime - last.current;
      last.current = next.playing ? currentTime : null;
      if (step > 0 && step < 3) listened.current += step / rate;
      if (!next.playing) {
        if (next.isLoaded && listened.current > 0) setHeard(id, currentTime);
        saveListening();
        return;
      }
      if (Math.abs(currentTime - saved.current) >= SAVE_EVERY) {
        saved.current = currentTime;
        setHeard(id, currentTime);
        saveListening();
      }
      if (sleep && (sleep.kind === 'time' ? Date.now() >= sleep.until : currentTime >= sleep.at - 0.3)) {
        player.pause();
        onSleep();
      } else if (repeat && repeat.kind !== 'episode' && currentTime >= repeat.end - 0.05) {
        last.current = null;
        player.seekTo(repeat.start).catch(() => {});
      }
    });
    return () => updates.remove();
  }, [player, id, sleep, repeat, rate, onSleep, saveListening]);

  return null;
}
