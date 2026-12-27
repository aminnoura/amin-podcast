import { router } from 'expo-router';
import { useEffect, useState } from 'react';

import { Button, Field, Note, Row, Screen } from '@/components/ui';
import type { Voice } from '@/lib/api';
import { useAppState } from '@/lib/app-state';
import { messageOf } from '@/lib/format';

const SPEEDS = [0.8, 0.9, 1, 1.1, 1.25];
const MAX = 20_000;

export default function NewEpisode() {
  const { api, draft, setDraft } = useAppState();
  const [voices, setVoices] = useState<Voice[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.voices().then(setVoices).catch((e) => setError(messageOf(e)));
  }, [api]);

  const addLine = (voice: Voice) => {
    const start = draft.script.trimEnd();
    setDraft({ script: `${start}${start ? '\n' : ''}${voice.scriptName}: ` });
  };

  const addMarks = async () => {
    setBusy(true);
    setError(null);
    try {
      const job = await api.startMarking(draft.script);
      router.push({ pathname: '/review', params: { job: job.id } });
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Field label="Title" value={draft.title} maxLength={200} onChangeText={(title) => setDraft({ title })} />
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
      />
      <Row>
        {voices.map((voice) => (
          <Button key={voice.id} title={`Add ${voice.label} line`} onPress={() => addLine(voice)} />
        ))}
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
      <Button kind="primary" title="Add vowel marks" busy={busy} disabled={!draft.script.trim()} onPress={addMarks} />
      <Note>You can check and correct the marks before the audio is made.</Note>
    </Screen>
  );
}
