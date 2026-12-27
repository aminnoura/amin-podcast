import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { Api, Sound } from './api';
import { messageOf } from './format';
import { release, takeOver } from './now-playing';

const LINK_LIFE = 9 * 60_000; // the server keeps a preview for ten minutes

/** Speaks one line at a time. `active` is the key of the line being loaded or played. */
export function usePreview(api: Api, speed: number, sound: Sound) {
  const player = useAudioPlayer(null, { updateInterval: 200 });
  const status = useAudioPlayerStatus(player);
  const links = useRef(new Map<string, { url: string; made: number }>());
  const latest = useRef(0);
  const [active, setActive] = useState<{ key: number; loading: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const stop = useCallback(() => {
    latest.current += 1;
    setActive(null);
    try {
      player.pause();
    } catch {
      // The player is already gone when the screen closes.
    }
  }, [player]);
  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
    return () => release(stop);
  }, [stop]);

  const play = async (key: number, script: string) => {
    takeOver(stop);
    stop();
    const request = latest.current;
    setError(null);
    setActive({ key, loading: true });
    try {
      const id = JSON.stringify([speed, sound.style, sound.hosts, script]);
      let link = links.current.get(id);
      if (!link || Date.now() - link.made > LINK_LIFE) {
        link = { url: await api.preview(script, speed, sound), made: Date.now() };
        links.current.set(id, link);
      }
      if (request !== latest.current) return;
      player.replace(link.url);
      player.play();
      setActive({ key, loading: false });
    } catch (e) {
      if (request !== latest.current) return;
      setActive(null);
      setError(messageOf(e));
    }
  };

  const playing = active && !(status.didJustFinish && !active.loading) ? active : null;
  return { active: playing, error, play, stop };
}
