import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform, StyleSheet, Text } from 'react-native';

import { Player } from '@/components/player';
import { ScriptEditor } from '@/components/script-editor';
import { Versions } from '@/components/versions';
import { Button, Card, Note, Progress, Row, Screen } from '@/components/ui';
import type { FullEpisode } from '@/lib/api';
import { useAppState } from '@/lib/app-state';
import { confirmDelete } from '@/lib/confirm';
import { describe, messageOf } from '@/lib/format';
import { shareAudio } from '@/lib/share';
import { useTheme } from '@/lib/theme';
import { usePoll } from '@/lib/use-poll';

const unfinished = (e: FullEpisode) => e.status === 'queued' || e.status === 'running';

export default function EpisodeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useAppState();
  const theme = useTheme();
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [edited, setEdited] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);
  const load = useCallback(() => api.episode(id), [api, id]);
  const { data: episode, error: loadError, reload } = usePoll(load, unfinished);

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
  const changed = edited !== null && edited !== episode.script;
  const update = async () => {
    if (edited === null) return;
    setUpdating(true);
    await attempt(async () => {
      await api.updateScript(id, edited);
      await reload();
      setEdited(null);
    });
    setUpdating(false);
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
          <Player key={episode.revision ?? 0} url={api.audioUrl(episode)} duration={episode.duration ?? 0} />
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
        <Button kind="danger" title="Delete" onPress={remove} />
      </Row>
      {error && <Note error>{error}</Note>}
      {episode.status === 'queued' || episode.status === 'running' ? (
        <Text selectable style={[styles.script, { color: theme.text }]}>
          {episode.script}
        </Text>
      ) : (
        <>
          {changed && (
            <Row>
              <Button kind="primary" title="Update audio" busy={updating} disabled={!edited?.trim()} onPress={update} />
              <Button title="Undo changes" disabled={updating} onPress={() => setEdited(null)} />
            </Row>
          )}
          <ScriptEditor
            api={api}
            script={edited ?? episode.script}
            original={episode.script}
            speed={episode.speed}
            hint="Heard a mistake? Tap the word to fix how it is read, then update the audio."
            onChange={setEdited}
          />
          <Versions api={api} episode={episode} onRestore={setEdited} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 24, fontWeight: '700' },
  script: { fontSize: 18, lineHeight: 38, writingDirection: 'rtl', textAlign: 'right' },
});
