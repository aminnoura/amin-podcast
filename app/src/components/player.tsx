import Slider from '@react-native-community/slider';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Action, Button, Chip, IconButton, Note, Row, Sheet } from '@/components/ui';
import { heard, newId, setBookmarks, setHeard, settings } from '@/lib/device';
import { clock } from '@/lib/format';
import { resumeAt, usePlayer, usePlayerStatus, type Repeat, type Track } from '@/lib/player';
import { useTheme } from '@/lib/theme';
import { chapterEnd, currentIndex } from '@/lib/timeline';

const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
const SLEEP_MINUTES = [5, 15, 30, 60];
const REPEATS: { kind: Repeat['kind']; title: string; short: string }[] = [
  { kind: 'sentence', title: 'This sentence', short: 'Sentence' },
  { kind: 'chapter', title: 'This chapter', short: 'Chapter' },
  { kind: 'episode', title: 'The whole episode', short: 'Episode' },
];

/** Where this episode is now, whether or not it is the one in the player. */
export function useEpisodePosition(track: Track) {
  const player = usePlayer();
  const status = usePlayerStatus();
  heard.use();
  const active = player.track?.id === track.id && player.track.revision === track.revision;
  return {
    active,
    playing: active && status.playing,
    failed: active && status.error,
    position: active ? status.position : resumeAt(track.id, track.duration),
    total: active && status.total ? status.total : track.duration,
    seek: (seconds: number) => {
      if (active) player.seek(seconds);
      else setHeard(track.id, Math.max(0, Math.min(track.duration, seconds)));
    },
  };
}

export function Player({ track }: { track: Track }) {
  const theme = useTheme();
  const { play, pause, rate, setRate, sleep, setSleep, repeat, setRepeat } = usePlayer();
  const { active, playing, failed, position: at, total, seek } = useEpisodePosition(track);
  const { skip } = settings.use();
  const [dragging, setDragging] = useState<number | null>(null);
  const [sheet, setSheet] = useState<'rate' | 'sleep' | 'chapters' | 'repeat' | null>(null);
  const [marked, setMarked] = useState(false);
  const position = Math.min(dragging ?? at, total);
  const { chapters, sentences } = track.timeline;
  const chapter = chapters[currentIndex(chapters, position)];
  const close = () => setSheet(null);

  const addBookmark = () => {
    const note = sentences[currentIndex(sentences, position)]?.text ?? '';
    setBookmarks(track.id, (old) => [...old, { id: newId(), at: position, note }]);
    setMarked(true);
    setTimeout(() => setMarked(false), 1500);
  };
  const timing = active ? sleep : null;
  const again = active ? repeat : null;
  const sleepLabel = !timing ? 'Off' : timing.kind === 'chapter' ? (chapters.length ? 'End of chapter' : 'End') : `${timing.minutes} min`;
  const repeatLabel = REPEATS.find((item) => item.kind === again?.kind)?.short;

  return (
    <View style={styles.player}>
      {chapter && (
        <Text numberOfLines={1} style={[styles.chapter, { color: theme.accent }]}>
          {chapter.title}
        </Text>
      )}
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
        onSlidingComplete={(value) => {
          seek(value);
          setDragging(null);
        }}
      />
      <View style={styles.times}>
        <Text style={[styles.time, { color: theme.muted }]}>{clock(position)}</Text>
        <Text style={[styles.time, { color: theme.muted }]}>{`−${clock(total - position)}`}</Text>
      </View>
      <View style={styles.controls}>
        <IconButton icon="back" text={String(skip)} label={`Back ${skip} seconds`} onPress={() => seek(at - skip)} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={playing ? 'Pause' : 'Play'}
          onPress={() => (playing ? pause() : play(track))}
          style={({ pressed }) => [styles.play, { backgroundColor: theme.accent, opacity: pressed ? 0.8 : 1 }]}>
          <Icon name={playing ? 'pause' : 'play'} color={theme.onAccent} size={34} />
        </Pressable>
        <IconButton icon="forward" text={String(skip)} label={`Forward ${skip} seconds`} onPress={() => seek(at + skip)} />
      </View>
      <View style={styles.tools}>
        <IconButton icon="clock" text={`${rate}×`} label={`Playback speed ${rate}`} selected={rate !== 1} onPress={() => setSheet('rate')} />
        <IconButton icon="moon" text={timing ? sleepLabel : undefined} label={`Sleep timer, ${sleepLabel}`} selected={timing !== null} disabled={!active} onPress={() => setSheet('sleep')} />
        <IconButton icon="repeat" text={repeatLabel} label={`Repeat, ${repeatLabel ?? 'Off'}`} selected={again !== null} disabled={!active} onPress={() => setSheet('repeat')} />
        {chapters.length > 0 && <IconButton icon="list" label="Chapters" onPress={() => setSheet('chapters')} />}
        <IconButton icon={marked ? 'check' : 'bookmark'} label="Add a bookmark here" selected={marked} onPress={addBookmark} />
      </View>
      {failed && <Note error>The audio could not be played. Download episodes to hear them without a connection.</Note>}

      {sheet === 'rate' && (
        <Sheet title="Playback speed" onClose={close}>
          <Note>This changes only how you listen, not the episode.</Note>
          <Row>
            {RATES.map((value) => (
              <Chip
                key={value}
                title={`${value}×`}
                label={`Play at ${value}`}
                selected={rate === value}
                onPress={() => {
                  setRate(value);
                  close();
                }}
              />
            ))}
          </Row>
        </Sheet>
      )}
      {sheet === 'sleep' && (
        <Sheet title="Pause the audio after" onClose={close}>
          <Row>
            {SLEEP_MINUTES.map((minutes) => (
              <Button
                key={minutes}
                title={`${minutes} minutes`}
                onPress={() => {
                  setSleep({ kind: 'time', minutes, until: Date.now() + minutes * 60_000 });
                  close();
                }}
              />
            ))}
            <Button
              title={chapters.length ? 'End of chapter' : 'End of episode'}
              onPress={() => {
                setSleep({ kind: 'chapter', at: chapterEnd(chapters, position, total) });
                close();
              }}
            />
            <Button
              title="Off"
              label="Sleep timer off"
              selected={sleep === null}
              onPress={() => {
                setSleep(null);
                close();
              }}
            />
          </Row>
        </Sheet>
      )}
      {sheet === 'repeat' && (
        <Sheet title="Repeat" onClose={close}>
          <Row>
            {REPEATS.filter(({ kind }) => kind === 'episode' || (kind === 'chapter' ? chapters : sentences).length > 0).map(({ kind, title }) => (
              <Button
                key={kind}
                title={title}
                selected={repeat?.kind === kind}
                onPress={() => {
                  setRepeat(kind);
                  close();
                }}
              />
            ))}
            <Button
              title="Off"
              label="Repeat off"
              selected={repeat === null}
              onPress={() => {
                setRepeat(null);
                close();
              }}
            />
          </Row>
        </Sheet>
      )}
      {sheet === 'chapters' && (
        <Sheet title="Chapters" onClose={close}>
          {chapters.map((item) => (
            <Action
              key={item.start + item.title}
              icon={item === chapter ? 'sound' : 'play'}
              title={`Chapter ${item.title}`}
              detail={clock(item.start)}
              onPress={() => {
                seek(item.start);
                close();
              }}
            />
          ))}
        </Sheet>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  player: { gap: 6 },
  chapter: { fontSize: 15, fontWeight: '600', textAlign: 'center' },
  slider: { width: '100%', height: 40 },
  times: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { fontSize: 13, fontVariant: ['tabular-nums'] },
  controls: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 20 },
  play: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  tools: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-evenly', marginTop: 8 },
});
