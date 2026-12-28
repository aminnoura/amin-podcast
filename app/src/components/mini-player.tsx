import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/icon';
import { clock } from '@/lib/format';
import { usePlayer, usePlayerStatus } from '@/lib/player';
import { useTheme } from '@/lib/theme';

/** What is playing, on every screen but its own. */
export function MiniPlayer({ except }: { except?: string }) {
  const { track } = usePlayer();
  return track && track.id !== except ? <Bar /> : null;
}

function Bar() {
  const theme = useTheme();
  const { track, play, pause, close } = usePlayer();
  const { playing, position, total } = usePlayerStatus();
  if (!track) return null;
  return (
    <View style={[styles.bar, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <View style={[styles.line, { backgroundColor: theme.accent, width: `${total ? (position / total) * 100 : 0}%` }]} />
      <View style={styles.content}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={playing ? 'Pause the episode' : 'Continue the episode'}
          onPress={() => (playing ? pause() : play(track))}
          style={[styles.play, { backgroundColor: theme.accent }]}>
          <Icon name={playing ? 'pause' : 'play'} color={theme.onAccent} size={20} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open ${track.title || 'Untitled'}, now playing`}
          onPress={() => router.push({ pathname: '/episode/[id]', params: { id: track.id } })}
          style={styles.text}>
          <Text numberOfLines={1} style={[styles.title, { color: theme.text }]}>
            {track.title || 'Untitled'}
          </Text>
          <Text style={[styles.time, { color: theme.muted }]}>{`${clock(position)} / ${clock(total)}`}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Close the player" onPress={close} style={styles.close}>
          <Icon name="close" color={theme.muted} size={20} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { borderTopWidth: 1 },
  line: { height: 2 },
  content: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 8, width: '100%', maxWidth: 760, alignSelf: 'center' },
  play: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '600', textAlign: 'left' },
  time: { fontSize: 13, fontVariant: ['tabular-nums'] },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
