import { router } from 'expo-router';
import { useRef, useState } from 'react';

import { Button, Field, Note, Row, Screen } from '@/components/ui';
import type { Voice } from '@/lib/api';
import { useAppState } from '@/lib/app-state';
import { confirm } from '@/lib/confirm';
import { messageOf } from '@/lib/format';
import { pickScript } from '@/lib/pick-script';
import { insertAt, pauseTag } from '@/lib/script';

const SPEEDS = [0.8, 0.9, 1, 1.1, 1.25];
const MAX = 20_000;

export default function NewEpisode() {
  const { api, voices, draft, setDraft, clearDraft } = useAppState();
  const cursor = useRef<number | null>(null);
  const [busy, setBusy] = useState<'marks' | 'audio' | 'file' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const addLine = (voice: Voice) => {
    const start = draft.script.trimEnd();
    setDraft({ script: `${start}${start ? '\n' : ''}${voice.scriptName}: ` });
  };

  const run = async (kind: 'marks' | 'audio' | 'file', action: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(null);
    }
  };
  const addMarks = () =>
    run('marks', async () => {
      const job = await api.startMarking(draft.script);
      router.push({ pathname: '/review', params: { job: job.id } });
    });
  const generateAsWritten = () =>
    run('audio', async () => {
      const episode = await api.createEpisode(draft, false);
      clearDraft();
      router.replace({ pathname: '/episode/[id]', params: { id: episode.id } });
    });
  const addPause = () => {
    const position = Math.min(cursor.current ?? draft.script.length, draft.script.length);
    setDraft({ script: insertAt(draft.script, position, pauseTag(2)) });
  };
  const importFile = () =>
    run('file', async () => {
      const file = await pickScript();
      if (!file) return;
      const { script } = await api.importScript(file.data);
      const use = () => setDraft({ script, title: draft.title || file.name.slice(0, 200) });
      if (draft.script.trim()) confirm('Replace the script you have now?', 'Replace', use);
      else use();
    });
  const empty = !draft.script.trim();

  return (
    <Screen>
      <Field label="Title" value={draft.title} maxLength={200} onChangeText={(title) => setDraft({ title })} />
      <Row>
        <Button title="Import a file" busy={busy === 'file'} disabled={busy !== null} onPress={importFile} />
      </Row>
      <Field
        label="Script"
        persian
        multiline
        scrollEnabled
        textAlignVertical="top"
        style={{ height: 320 }}
        maxLength={MAX}
        value={draft.script}
        placeholder={'رضا: سلام، به پادکست ما خوش آمدید.\nامیر: سلام رضا!'}
        onChangeText={(script) => setDraft({ script })}
        onSelectionChange={(e) => {
          cursor.current = e.nativeEvent.selection.end;
        }}
      />
      <Row>
        {voices.map((voice) => (
          <Button key={voice.id} title={`Add ${voice.label} line`} onPress={() => addLine(voice)} />
        ))}
        <Button title="Add pause" onPress={addPause} />
      </Row>
      <Note>Speed</Note>
      <Row>
        {SPEEDS.map((speed) => (
          <Button
            key={speed}
            title={`${speed}×`}
            label={`Speed ${speed}`}
            selected={draft.speed === speed}
            onPress={() => setDraft({ speed })}
          />
        ))}
      </Row>
      {error && <Note error>{error}</Note>}
      <Button kind="primary" title="Add vowel marks" busy={busy === 'marks'} disabled={empty || busy !== null} onPress={addMarks} />
      <Note>You can check and correct the marks before the audio is made.</Note>
      <Button title="Skip and generate audio" busy={busy === 'audio'} disabled={empty || busy !== null} onPress={generateAsWritten} />
      <Note>Reads your text exactly as written, without adding vowel marks.</Note>
    </Screen>
  );
}
