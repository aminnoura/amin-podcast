import { useEffect, useMemo, useState } from 'react';

import type { Timeline } from './api';
import { useAppState } from './app-state';
import { downloads, type LocalEpisode } from './device';
import { localAudio, readCopy } from './library';
import { usePlayer, usePlayerStatus, type Track } from './player';
import { NO_TIMELINE } from './timeline';

/** The address of the downloaded audio, found ahead of time so that a tap can start it at once. */
export function useLocalAudio(episode: LocalEpisode | null): string | null {
  const kept = downloads.use()[episode?.id ?? ''];
  const [found, setFound] = useState<{ key: string; address: string | null } | null>(null);
  const key = episode && kept ? `${episode.id}-${kept.revision}-${episode.revision ?? 0}` : '';
  useEffect(() => {
    if (!episode || !key) return;
    let active = true;
    localAudio(episode).then((address) => active && setFound({ key, address }));
    return () => {
      active = false;
    };
    // The key says everything that matters about the episode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return key && found?.key === key ? found.address : null;
}

export function useTrack(episode: LocalEpisode | null, timeline: Timeline): Track | null {
  const { api } = useAppState();
  const local = useLocalAudio(episode);
  return useMemo(
    () =>
      episode?.status === 'done'
        ? {
            id: episode.id,
            revision: episode.revision ?? 0,
            title: episode.title,
            url: local ?? api.audioUrl(episode),
            duration: episode.duration ?? 0,
            timeline,
          }
        : null,
    [api, episode, local, timeline],
  );
}

/** Plays or pauses an episode from a list. */
export function usePlayEpisode(episode: LocalEpisode): () => void {
  const track = useTrack(episode, NO_TIMELINE);
  const player = usePlayer();
  const { playing } = usePlayerStatus();
  return () => {
    if (!track) return;
    if (player.track?.id === track.id && playing) return player.pause();
    player.play(player.track?.id === track.id && player.track.revision === track.revision ? player.track : track);
    readCopy(track.id).then((copy) => {
      if (copy && (copy.episode.revision ?? 0) === track.revision) player.setTimeline(track.id, copy.timeline);
    });
  };
}
