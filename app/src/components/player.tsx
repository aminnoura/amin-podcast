import Slider from '@react-native-community/slider';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Transcript } from '@/components/transcript';
import { Button, Note, Row, Sheet } from '@/components/ui';
import type { Timeline } from '@/lib/api';
import { clock } from '@/lib/format';
import { prepareAudio, release, takeOver } from '@/lib/now-playing';
import { positionKey, readPref, savePref, usePref } from '@/lib/prefs';
import { useTheme } from '@/lib/theme';
import { chapterEnd, currentIndex } from '@/lib/timeline';

const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
const SLEEP_MINUTES = [5, 15, 30];
const SAVE_EVERY = 5; // seconds of audio

type Sleep = { kind: 'time'; until: number; minutes: number } | { kind: 'chapter'; at: number };
type Props = { id: string; title: string; url: string; duration: number; timeline: Timeline };

export function Player({ id, title, url, duration, timeline }: Props) {
  const theme = useTheme();
  const player = useAudioPlayer(url, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  const [dragging, setDragging] = useState<number | null>(null);
  const [error, setError] = useState(false);
  const [rate, setRate] = usePref('rate', 1);
  const [following, setFollowing] = usePref('follow', false);
  const [sleep, setSleep] = useState<Sleep | null>(null);
  const [sheet, setSheet] = useState<'rate' | 'sleep' | 'chapters' | null>(null);
  const [resumeAt, setResumeAt] = useState<number | null>(null);
  const heard = useRef<number | null>(null);
  const resumed = useRef(false);
  const total = status.duration > 0 && Number.isFinite(status.duration) ? status.duration : duration;
  const position = Math.min(dragging ?? status.currentTime, total);
  const { chapters } = timeline;
  const chapter = chapters[currentIndex(chapters, position)];
  const close = () => setSheet(null);

  const stop = useCallback(() => player.pause(), [player]);
  useEffect(() => {
    prepareAudio();
    return () => release(stop);
  }, [stop]);

  // Continue where this device stopped.
  useEffect(() => {
    let active = true;
    readPref(positionKey(id), 0).then((saved) => active && setResumeAt(saved));
    return () => {
      active = false;
      if (heard.current !== null) savePref(positionKey(id), heard.current);
    };
  }, [id]);
  useEffect(() => {
    if (!status.isLoaded || resumeAt === null || resumed.current) return;
    resumed.current = true;
    if (resumeAt > 3 && resumeAt < duration - 5) player.seekTo(resumeAt).catch(() => {});
  }, [player, status.isLoaded, resumeAt, duration]);

  useEffect(() => {
    // Loading resets the speed. "high" keeps the voice at its own pitch.
    if (status.isLoaded) player.setPlaybackRate(rate, 'high');
  }, [player, status.isLoaded, rate]);

  // Runs with the screen off too, where a timer could be late.
  useEffect(() => {
    const updates = player.addListener('playbackStatusUpdate', (now) => {
      if (now.didJustFinish) {
        heard.current = 0;
        savePref(positionKey(id), 0);
        setSleep(null);
        return;
      }
      if (!now.playing) return;
      if (heard.current === null || Math.abs(now.currentTime - heard.current) >= SAVE_EVERY) {
        savePref(positionKey(id), now.currentTime);
        heard.current = now.currentTime;
      }
      if (sleep && (sleep.kind === 'time' ? Date.now() >= sleep.until : now.currentTime >= sleep.at - 0.3)) {
        player.pause();
        setSleep(null);
      }
    });
    return () => updates.remove();
  }, [player, id, sleep]);

  const seek = async (seconds: number) => {
    const target = Math.max(0, Math.min(total, seconds));
    if (sleep?.kind === 'chapter') setSleep({ kind: 'chapter', at: chapterEnd(chapters, target, total) });
    heard.current = target;
    savePref(positionKey(id), target);
    await player.seekTo(target).catch(() => setError(true));
  };
  const toggle = async () => {
    setError(false);
    if (status.playing) {
      heard.current = status.currentTime;
      savePref(positionKey(id), status.currentTime);
      return player.pause();
    }
    // A timer that ran out while paused must not stop the audio straight away.
    if (sleep?.kind === 'time' && Date.now() >= sleep.until) setSleep(null);
    if (total - status.currentTime < 0.3) await seek(0);
    takeOver(stop);
    player.play();
    player.setActiveForLockScreen(
      true,
      { title: title || 'Untitled', artist: 'Amin Podcast' },
      { showSeekForward: true, showSeekBackward: true },
    );
  };
  const sleepLabel = !sleep ? 'Off' : sleep.kind === 'chapter' ? (chapters.length ? 'End of chapter' : 'End') : `${sleep.minutes} min`;

  return (
    <View style={styles.player}>
      {chapter && <Text style={[styles.chapter, { color: theme.text }]}>{chapter.title}</Text>}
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
      <Row>
        <Button title={`${rate}×`} label={`Playback speed ${rate}`} onPress={() => setSheet('rate')} />
        <Button title={`Sleep: ${sleepLabel}`} label={`Sleep timer, ${sleepLabel}`} selected={sleep !== null} onPress={() => setSheet('sleep')} />
        {chapters.length > 0 && <Button title="Chapters" onPress={() => setSheet('chapters')} />}
        {timeline.sentences.length > 0 && (
          <Button title="Follow the text" selected={following} onPress={() => setFollowing(!following)} />
        )}
      </Row>
      {following && timeline.sentences.length > 0 && <Transcript timeline={timeline} position={position} onSeek={seek} />}
      {error && <Note error>The audio could not be played. Check your connection.</Note>}

      {sheet === 'rate' && (
        <Sheet onClose={close}>
          <Note>Playback speed. This changes only how you listen, not the episode.</Note>
          <Row>
            {RATES.map((value) => (
              <Button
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
        <Sheet onClose={close}>
          <Note>Pause the audio after</Note>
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
            {chapters.length > 0 && (
              <Button
                title="End of chapter"
                onPress={() => {
                  setSleep({ kind: 'chapter', at: chapterEnd(chapters, position, total) });
                  close();
                }}
              />
            )}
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
      {sheet === 'chapters' && (
        <Sheet onClose={close}>
          {chapters.map((item) => (
            <Button
              key={item.start + item.title}
              title={`${item.title} · ${clock(item.start)}`}
              label={`Chapter ${item.title}`}
              selected={item === chapter}
              onPress={() => {
                seek(item.start);
                close();
              }}
            />
          ))}
          <Row>
            <Button title="Close" onPress={close} />
          </Row>
        </Sheet>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  player: { gap: 8 },
  chapter: { fontSize: 16, fontWeight: '600', writingDirection: 'rtl', textAlign: 'right' },
  slider: { width: '100%', height: 40 },
  times: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { fontSize: 14, fontVariant: ['tabular-nums'] },
});
