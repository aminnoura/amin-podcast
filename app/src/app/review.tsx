import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { Button, Card, Field, Note, Progress, Row, Screen } from '@/components/ui';
import { WordEditor } from '@/components/word-editor';
import type { MarkingJob } from '@/lib/api';
import { useAppState } from '@/lib/app-state';
import { messageOf } from '@/lib/format';
import { hasMarks, splitWords, withoutEzafe } from '@/lib/marks';
import { useTheme } from '@/lib/theme';
import { usePoll } from '@/lib/use-poll';

const unfinished = (job: MarkingJob) => job.status === 'queued' || job.status === 'running';

export default function Review() {
  const { job: jobId } = useLocalSearchParams<{ job: string }>();
  const { api, draft, clearDraft } = useAppState();
  const theme = useTheme();
  const [edited, setEdited] = useState<string | null>(null);
  const [asText, setAsText] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => api.marking(jobId), [api, jobId]);
  const { data: job, error: loadError, reload } = usePoll(load, unfinished);
  const script = edited ?? job?.script ?? '';
  const parts = useMemo(() => splitWords(script), [script]);
  const original = useMemo(() => new Set(splitWords(draft.script)), [draft.script]);

  if (loadError || job?.status === 'failed') {
    return (
      <Screen>
        <Note error>{loadError ?? job?.error}</Note>
        <Row>
          {loadError && <Button kind="primary" title="Try again" onPress={reload} />}
          <Button title="Back to script" onPress={() => router.back()} />
        </Row>
      </Screen>
    );
  }
  if (!job?.script) {
    return (
      <Screen>
        <Note>Adding vowel marks…</Note>
        <Progress value={job?.progress ?? 0} />
      </Screen>
    );
  }

  const saveWord = async (word: string, remember: boolean) => {
    setEdited(parts.map((part, i) => (i === editing ? word : part)).join(''));
    setEditing(null);
    setError(null);
    if (!remember) return;
    try {
      await api.saveWord(withoutEzafe(word));
    } catch (e) {
      setError(`The word was changed here but not remembered. ${messageOf(e)}`);
    }
  };

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const episode = await api.createEpisode({ title: draft.title, script, speed: draft.speed });
      clearDraft();
      router.dismissTo('/');
      router.push({ pathname: '/episode/[id]', params: { id: episode.id } });
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Row>
        <Button title="Fix words" selected={!asText} onPress={() => setAsText(false)} />
        <Button title="Edit text" selected={asText} onPress={() => setAsText(true)} />
      </Row>
      {asText ? (
        <Field label="Script" persian multiline textAlignVertical="top" style={{ height: 400 }} value={script} onChangeText={setEdited} />
      ) : (
        <>
          <Note>Highlighted words got new marks. Tap any word to change how it is read.</Note>
          <Card>
            <Text style={[styles.script, { color: theme.text }]}>
              {parts.map((part, i) =>
                i % 2 ? (
                  <Text
                    key={i}
                    accessibilityRole="button"
                    onPress={() => setEditing(i)}
                    style={hasMarks(part) && !original.has(part) ? { backgroundColor: theme.highlight } : undefined}>
                    {part}
                  </Text>
                ) : (
                  part
                ),
              )}
            </Text>
          </Card>
        </>
      )}
      {error && <Note error>{error}</Note>}
      <Button kind="primary" title="Generate audio" busy={busy} disabled={!script.trim()} onPress={generate} />
      {editing !== null && <WordEditor word={parts[editing]} onCancel={() => setEditing(null)} onSave={saveWord} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  script: { fontSize: 20, lineHeight: 42, writingDirection: 'rtl', textAlign: 'right' },
});
