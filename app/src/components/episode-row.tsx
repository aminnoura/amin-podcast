import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Action, IconButton, Progress, Sheet } from '@/components/ui';
import { useAppState } from '@/lib/app-state';
import { confirmDelete } from '@/lib/confirm';
import { downloads, favourites, heard, setHeard, toggleFavourite, type LocalEpisode } from '@/lib/device';
import { clock, describe, messageOf, size } from '@/lib/format';
import { activity, download, forgetEpisode, removeDownload } from '@/lib/library';
import { isStarted } from '@/lib/organise';
import { usePlayer, usePlayerStatus } from '@/lib/player';
import { useTheme } from '@/lib/theme';
import { usePlayEpisode } from '@/lib/use-track';

export const openEpisode = (id: string) => router.push({ pathname: '/episode/[id]', params: { id } });

export function EpisodeRow({ episode, excerpt }: { episode: LocalEpisode; excerpt?: string | null }) {
  const theme = useTheme();
  const { id } = episode;
  const title = episode.title || 'Untitled';
  const [menu, setMenu] = useState(false);
  const toggle = usePlayEpisode(episode);
  const { track } = usePlayer();
  const { playing } = usePlayerStatus();
  const isPlaying = playing && track?.id === id;
  const state = heard.use()[id];
  const kept = downloads.use()[id];
  const starred = favourites.use().includes(id);
  const busy = activity.use()[id] === 'busy';
  const making = episode.status === 'queued' || episode.status === 'running';
  const total = episode.duration ?? 0;
  const started = isStarted(state) && total > 0;
  const details = [
    started ? `${clock(total - state!.at)} left` : describe(episode),
    ...(state?.done && !started ? ['Played'] : []),
    ...(episode.gone ? ['Only on this device'] : []),
    new Date(episode.created * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }),
  ].join(' · ');

  return (
    <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <View style={styles.row}>
        {episode.status === 'done' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isPlaying ? `Pause ${title}` : `Play ${title}`}
            onPress={toggle}
            style={({ pressed }) => [styles.lead, { backgroundColor: theme.soft, opacity: pressed ? 0.7 : 1 }]}>
            <Icon name={isPlaying ? 'pause' : 'play'} color={theme.accent} />
          </Pressable>
        ) : (
          <View style={[styles.lead, { backgroundColor: making ? theme.soft : theme.dangerSoft }]}>
            {making ? <ActivityIndicator color={theme.accent} size="small" /> : <Icon name="alert" color={theme.danger} />}
          </View>
        )}
        <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={() => openEpisode(id)} style={styles.text}>
          <Text numberOfLines={2} style={[styles.title, { color: theme.text }]}>
            {title}
          </Text>
          <View style={styles.details}>
            {starred && <Icon name="starred" color={theme.accent} size={14} />}
            {kept && <Icon name="download" color={theme.accent} size={14} />}
            <Text style={[styles.detail, { color: episode.status === 'failed' ? theme.danger : theme.muted }]}>{details}</Text>
          </View>
        </Pressable>
        <IconButton icon="more" label={`Options for ${title}`} onPress={() => setMenu(true)} />
      </View>
      {excerpt && <Text style={[styles.excerpt, { color: theme.muted }]}>{excerpt}</Text>}
      {making && <Progress quiet value={episode.progress} />}
      {started && <Progress quiet value={state!.at / total} />}
      {menu && (
        <Sheet title={title} onClose={() => setMenu(false)}>
          <EpisodeActions episode={episode} busy={busy} onDone={() => setMenu(false)} />
        </Sheet>
      )}
    </View>
  );
}

/** What can be done with an episode in the list. */
function EpisodeActions({ episode, busy, onDone }: { episode: LocalEpisode; busy: boolean; onDone: () => void }) {
  const theme = useTheme();
  const { api } = useAppState();
  const player = usePlayer();
  const [error, setError] = useState<string | null>(null);
  const { id } = episode;
  const kept = downloads.use()[id];
  const starred = favourites.use().includes(id);
  const state = heard.use()[id];
  const problem = activity.use()[id];
  const played = Boolean(state?.done);
  const then = (action: () => void) => () => {
    action();
    onDone();
  };
  const remove = () =>
    confirmDelete('Delete this episode?', async () => {
      try {
        if (!episode.gone) await api.deleteEpisode(id);
        if (player.track?.id === id) player.close();
        await forgetEpisode(id);
        onDone();
      } catch (e) {
        setError(messageOf(e));
      }
    });
  return (
    <>
      {episode.status === 'done' &&
        (kept ? (
          <Action icon="trash" title="Remove download" detail={size(kept.bytes)} onPress={then(() => removeDownload(id))} />
        ) : (
          <Action icon="download" title="Download" detail="Listen without a connection" busy={busy} onPress={() => download(api, episode)} />
        ))}
      <Action
        icon={starred ? 'starred' : 'star'}
        title={starred ? 'Remove from favourites' : 'Add to favourites'}
        onPress={then(() => toggleFavourite(id))}
      />
      {episode.status === 'done' && (
        <Action
          icon={played ? 'undo' : 'check'}
          title={played ? 'Mark as unplayed' : 'Mark as played'}
          onPress={then(() => {
            if (player.track?.id === id) player.close();
            setHeard(id, 0, !played);
          })}
        />
      )}
      <Action icon="trash" danger title="Delete" onPress={remove} />
      {(error ?? (problem && problem !== 'busy')) && <Text style={{ color: theme.danger }}>{error ?? problem}</Text>}
    </>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 12, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  lead: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 4 },
  title: { fontSize: 17, lineHeight: 26, fontWeight: '600', textAlign: 'left' },
  details: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  detail: { fontSize: 14, flexShrink: 1 },
  excerpt: { fontSize: 15, lineHeight: 28, writingDirection: 'rtl', textAlign: 'right' },
});
