import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, StyleSheet, Text } from 'react-native';

import { Player } from '@/components/player';
import { ScriptEditor } from '@/components/script-editor';
import { RenameSheet } from '@/components/rename-sheet';
import { SoundSettings } from '@/components/sound-settings';
import { Versions } from '@/components/versions';
import { Button, Card, Note, Progress, Row, Screen } from '@/components/ui';
import type { FullEpisode, Sound, Timeline } from '@/lib/api';
import { useAppState } from '@/lib/app-state';
import { confirmDelete } from '@/lib/confirm';
import { describe, messageOf } from '@/lib/format';
import { shareAudio } from '@/lib/share';
import { DEFAULT_SOUND, sameSound } from '@/lib/sound';
import { useTheme } from '@/lib/theme';
import { NO_TIMELINE } from '@/lib/timeline';
import { usePoll } from '@/lib/use-poll';

type Edits = { script?: string; sound?: Sound; speed?: number };

const unfinished = (e: FullEpisode) => e.status === 'queued' || e.status === 'running';

export default function EpisodeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useAppState();
  const theme = useTheme();
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [edits, setEdits] = useState<Edits>({});
  const [updating, setUpdating] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [timeline, setTimeline] = useState<{ audio: string; data: Timeline } | null>(null);
  const load = useCallback(() => api.episode(id), [api, id]);
  const { data: episode, error: loadError, reload } = usePoll(load, unfinished);

  const audio = episode?.status === 'done' ? api.audioUrl(episode) : null;
  useEffect(() => {
    if (!audio) return;
    let active = true;
    // Without it the audio still plays, only without the text and chapters.
    api.timeline(id).then((data) => active && setTimeline({ audio, data })).catch(() => {});
    return () => {
      active = false;
    };
  }, [api, id, audio]);

  if (!episode) {
    return (
      <Screen>
        {loadError ? (
          <>
            <Note error>{loadError}</Note>
            <Row>
              <Button title="Try again" onPress={reload} />
            </Row>
          </>
        ) : (
          <Note>Loading…</Note>
        )}
      </Screen>
    );
  }

  const attempt = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(messageOf(e));
    }
  };
  const share = async () => {
    setSharing(true);
    await attempt(() => shareAudio(api.audioUrl(episode), episode.title));
    setSharing(false);
  };
  const saved = { script: episode.script, speed: episode.speed, sound: { ...DEFAULT_SOUND, ...episode.sound } };
  const next = { ...saved, ...edits };
  const changed = next.script !== saved.script || next.speed !== saved.speed || !sameSound(next.sound, saved.sound);
  const edit = (change: Edits) => setEdits((old) => ({ ...old, ...change }));
  const update = async () => {
    setUpdating(true);
    await attempt(async () => {
      await api.updateEpisode(id, next);
      await reload();
      setEdits({});
    });
    setUpdating(false);
  };
  const duplicate = async () => {
    setDuplicating(true);
    await attempt(async () => {
      const copy = await api.duplicate(id);
      router.dismissTo('/');
      router.push({ pathname: '/episode/[id]', params: { id: copy.id } });
    });
    setDuplicating(false);
  };
  const remove = () =>
    confirmDelete('Delete this episode?', () =>
      attempt(async () => {
        await api.deleteEpisode(id);
        router.dismissTo('/');
      }),
    );

  return (
    <Screen>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
        {episode.title || 'Untitled'}
      </Text>
      <Card>
        {episode.status === 'done' ? (
          <Player
            key={episode.revision ?? 0}
            id={id}
            title={episode.title}
            url={api.audioUrl(episode)}
            duration={episode.duration ?? 0}
            timeline={timeline?.audio === audio ? timeline.data : NO_TIMELINE}
          />
        ) : episode.status === 'failed' ? (
          <>
            <Note error>{episode.error}</Note>
            <Row>
              <Button
                kind="primary"
                title="Try again"
                onPress={() =>
                  attempt(async () => {
                    await api.retry(id);
                    reload();
                  })
                }
              />
            </Row>
          </>
        ) : (
          <>
            <Note>{describe(episode)}</Note>
            <Progress value={episode.progress} />
            {loadError && (
              <>
                <Note error>{loadError}</Note>
                <Row>
                  <Button title="Try again" onPress={reload} />
                </Row>
              </>
            )}
          </>
        )}
      </Card>
      <Row>
        {episode.status === 'done' && (
          <Button title={Platform.OS === 'web' ? 'Download MP3' : 'Share MP3'} busy={sharing} onPress={share} />
        )}
        <Button title="Rename" onPress={() => setRenaming(true)} />
        {(episode.status === 'done' || episode.status === 'failed') && (
          <Button title="Duplicate" busy={duplicating} onPress={duplicate} />
        )}
        <Button kind="danger" title="Delete" onPress={remove} />
      </Row>
      {renaming && (
        <RenameSheet
          title={episode.title}
          onSave={async (title) => {
            await api.rename(id, title);
            await reload();
            setRenaming(false);
          }}
          onCancel={() => setRenaming(false)}
        />
      )}
      {error && <Note error>{error}</Note>}
      {episode.status === 'queued' || episode.status === 'running' ? (
        <Text selectable style={[styles.script, { color: theme.text }]}>
          {episode.script}
        </Text>
      ) : (
        <>
          {changed && (
            <Row>
              <Button kind="primary" title="Update audio" busy={updating} disabled={!next.script.trim()} onPress={update} />
              <Button title="Undo changes" disabled={updating} onPress={() => setEdits({})} />
            </Row>
          )}
          <SoundSettings api={api} sound={next.sound} speed={next.speed} onChange={edit} />
          <ScriptEditor
            api={api}
            script={next.script}
            original={episode.script}
            speed={next.speed}
            sound={next.sound}
            hint="Heard a mistake? Tap the word to fix how it is read, then update the audio."
            onChange={(script) => edit({ script })}
          />
          <Versions api={api} episode={episode} onRestore={(script) => edit({ script })} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 24, fontWeight: '700' },
  script: { fontSize: 18, lineHeight: 38, writingDirection: 'rtl', textAlign: 'right' },
});
