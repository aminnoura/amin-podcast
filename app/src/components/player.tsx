import Slider from '@react-native-community/slider';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button, Note, Row } from '@/components/ui';
import { clock } from '@/lib/format';
import { release, takeOver } from '@/lib/now-playing';
import { useTheme } from '@/lib/theme';

export function Player({ url, duration }: { url: string; duration: number }) {
  const theme = useTheme();
  const player = useAudioPlayer(url, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  const [dragging, setDragging] = useState<number | null>(null);
  const [error, setError] = useState(false);
  const total = status.duration > 0 && Number.isFinite(status.duration) ? status.duration : duration;
  const position = Math.min(dragging ?? status.currentTime, total);

  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
  }, []);

  const stop = useCallback(() => player.pause(), [player]);
  useEffect(() => () => release(stop), [stop]);

  const seek = (seconds: number) => player.seekTo(Math.max(0, Math.min(total, seconds))).catch(() => setError(true));
  const toggle = async () => {
    setError(false);
    if (status.playing) return player.pause();
    if (total - status.currentTime < 0.3) await seek(0);
    takeOver(stop);
    player.play();
  };

  return (
    <View style={styles.player}>
      <Slider
        accessibilityLabel="Position"
        style={styles.slider}
        minimumValue={0}
        maximumValue={total}
        value={position}
        minimumTrackTintColor={theme.accent}
        maximumTrackTintColor={theme.border}
        thumbTintColor={theme.accent}
        onSlidingStart={setDragging}
        onValueChange={(value) => setDragging((old) => (old === null ? null : value))}
        onSlidingComplete={async (value) => {
          await seek(value);
          setDragging(null);
        }}
      />
      <View style={styles.times}>
        <Text style={[styles.time, { color: theme.muted }]}>{clock(position)}</Text>
        <Text style={[styles.time, { color: theme.muted }]}>{clock(total)}</Text>
      </View>
      <Row>
        <Button title="−15 s" label="Back 15 seconds" onPress={() => seek(status.currentTime - 15)} />
        <Button kind="primary" title={status.playing ? 'Pause' : 'Play'} onPress={toggle} />
        <Button title="+15 s" label="Forward 15 seconds" onPress={() => seek(status.currentTime + 15)} />
      </Row>
      {error && <Note error>The audio could not be played. Check your connection.</Note>}
    </View>
  );
}

const styles = StyleSheet.create({
  player: { gap: 8 },
  slider: { width: '100%', height: 40 },
  times: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { fontSize: 14, fontVariant: ['tabular-nums'] },
});
