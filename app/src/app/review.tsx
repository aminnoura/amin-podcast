import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';

import { ScriptEditor } from '@/components/script-editor';
import { Button, Note, Progress, Row, Screen } from '@/components/ui';
import type { MarkingJob } from '@/lib/api';
import { useAppState } from '@/lib/app-state';
import { deleteDraft, drafts } from '@/lib/device';
import { messageOf } from '@/lib/format';
import { usePoll } from '@/lib/use-poll';

const keepGoing = (job: MarkingJob) => job.status === 'queued' || job.status === 'running';

export default function Review() {
  const { job: jobId, draft: draftId } = useLocalSearchParams<{ job: string; draft: string }>();
  const { api } = useAppState();
  const draft = drafts.use().find((d) => d.id === draftId);
  const [edited, setEdited] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => api.marking(jobId), [api, jobId]);
  const { data: job, error: loadError, reload } = usePoll(load, { keepGoing });
  const script = edited ?? job?.script ?? '';

  if (!draft) return <Screen>{!busy && <Note>This draft is no longer on this device.</Note>}</Screen>;
  if ((loadError && !job?.script) || job?.status === 'failed') {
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

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const episode = await api.createEpisode({ ...draft, script });
      router.dismissTo('/');
      router.push({ pathname: '/episode/[id]', params: { id: episode.id } });
      deleteDraft(draft.id);
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };

  return (
    <Screen
      footer={
        <>
          <Button kind="primary" title="Generate audio" busy={busy} disabled={!script.trim()} onPress={generate} />
          {error && <Note error>{error}</Note>}
        </>
      }>
      <ScriptEditor
        api={api}
        script={script}
        original={draft.script}
        sound={draft.sound}
        speed={draft.speed}
        hint="Highlighted words got new marks. Tap any word to change how it is read."
        onChange={setEdited}
      />
    </Screen>
  );
}
