import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View, type TextInputInstance } from 'react-native';

import { PauseSheet } from '@/components/pause-sheet';
import { SoundSettings } from '@/components/sound-settings';
import { Action, Button, Card, Chip, ChipLine, Field, IconButton, Note, Row, Screen, Sheet } from '@/components/ui';
import type { Voice } from '@/lib/api';
import { useAppState } from '@/lib/app-state';
import { confirm } from '@/lib/confirm';
import { deleteDraft, drafts, editDraft, newDraft, newId, online, outbox, templates, type Draft } from '@/lib/device';
import { messageOf, roughly } from '@/lib/format';
import { pickFile } from '@/lib/pick-file';
import { CHAPTER_TAG, insertAt } from '@/lib/script';
import { MAX_SCRIPT, problemsOf, statsOf } from '@/lib/script-check';
import { shareText } from '@/lib/share';
import { hostsOf } from '@/lib/sound';
import { useScriptText, useTheme } from '@/lib/theme';
import { useUndo } from '@/lib/use-undo';

export default function NewEpisode() {
  const { draft: id } = useLocalSearchParams<{ draft?: string }>();
  const draft = drafts.use().find((d) => d.id === id);
  useEffect(() => {
    if (!id) router.setParams({ draft: newDraft() });
  }, [id]);
  if (draft) return <Editor key={draft.id} draft={draft} />;
  return <Screen>{id && <Note>This draft is no longer on this device.</Note>}</Screen>;
}

function Editor({ draft }: { draft: Draft }) {
  const { api, voices, connected } = useAppState();
  const theme = useTheme();
  const text = useScriptText(18);
  const isOnline = online.use() && connected;
  const { id, script } = draft;
  const input = useRef<TextInputInstance>(null);
  const cursor = useRef<number | null>(null);
  const [busy, setBusy] = useState<'marks' | 'audio' | 'file' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [checking, setChecking] = useState(false);
  const edit = (next: Partial<Draft>) => editDraft(id, next);
  const setScript = (next: string) => edit({ script: next.slice(0, MAX_SCRIPT) });
  const { undo, redo } = useUndo(script, setScript);

  const hosts = useMemo(() => hostsOf(voices, draft.sound), [voices, draft.sound]);
  const stats = useMemo(
    () => statsOf(script, hosts, draft.speed, draft.sound),
    [script, hosts, draft.speed, draft.sound],
  );
  const problems = useMemo(() => problemsOf(script, hosts), [script, hosts]);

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
      const job = await api.startMarking(script, draft.sound);
      router.push({ pathname: '/review', params: { job: job.id, draft: id } });
    });
  const generateAsWritten = () =>
    run('audio', async () => {
      const episode = await api.createEpisode(draft, 'none');
      router.replace({ pathname: '/episode/[id]', params: { id: episode.id } });
      deleteDraft(id);
    });
  const sendLater = (marks: boolean) => {
    const { title, speed, sound } = draft;
    outbox.set((old) => [...old, { id: newId(), kind: 'create', title, script, speed, sound, marks, added: Date.now(), error: null }]);
    router.dismissTo('/drafts');
    deleteDraft(id);
  };

  const addToEnd = (line: string) => {
    const start = script.trimEnd();
    setScript(`${start}${start ? '\n' : ''}${line}`);
  };
  const addPause = (tag: string) => {
    setPausing(false);
    setScript(insertAt(script, Math.min(cursor.current ?? script.length, script.length), tag));
  };
  const importFile = () =>
    run('file', async () => {
      const file = await pickFile('script');
      if (!file) return;
      setMenu(false);
      const found = await api.importScript(file.data);
      const use = () => edit({ script: found.script, title: draft.title || file.name });
      if (script.trim()) confirm('Replace the script you have now?', 'Replace', use);
      else use();
    });
  const goToLine = (line: number) => {
    setChecking(false);
    const lines = script.split('\n');
    const start = lines.slice(0, line - 1).reduce((sum, l) => sum + l.length + 1, 0);
    const end = start + lines[line - 1].length;
    // After the sheet is gone, or it takes the focus back.
    setTimeout(() => {
      input.current?.focus();
      if (Platform.OS === 'web') (input.current as unknown as HTMLTextAreaElement | null)?.setSelectionRange(start, end);
      else input.current?.setSelection(start, end);
    }, 350);
  };
  const saveTemplate = () => {
    const name = draft.title.trim() || 'My template';
    templates.set((old) => [...old, { id: newId(), name, script }]);
    setSaved(`Saved as the template “${name}”.`);
    setMenu(false);
  };
  const empty = !script.trim();
  const share = stats.hosts.length > 1 ? stats.hosts.map((h) => `\u2068${h.name}\u2069 ${Math.round(h.share * 100)}%`).join(', ') : null;

  return (
    <Screen
      footer={
        isOnline ? (
          <>
            <Button kind="primary" title="Add vowel marks" busy={busy === 'marks'} disabled={empty || busy !== null} onPress={addMarks} />
            <Button title="Skip and generate audio" busy={busy === 'audio'} disabled={empty || busy !== null} onPress={generateAsWritten} />
          </>
        ) : (
          <>
            <Button kind="primary" title="Make when online" disabled={empty} onPress={() => sendLater(true)} />
            <Button title="Without vowel marks" disabled={empty} onPress={() => sendLater(false)} />
          </>
        )
      }>
      <Field label="Title" value={draft.title} maxLength={200} onChangeText={(title) => edit({ title })} />
      <View style={styles.editor}>
        <View style={styles.tools}>
          <Text style={[styles.label, { color: theme.muted }]}>Script</Text>
          <IconButton icon="undo" label="Undo" disabled={!undo} onPress={() => undo?.()} />
          <IconButton icon="redo" label="Redo" disabled={!redo} onPress={() => redo?.()} />
          <IconButton icon="more" label="Script options" busy={busy === 'file'} onPress={() => setMenu(true)} />
        </View>
        <Field
          ref={input}
          label="Script"
          hideLabel
          persian
          multiline
          scrollEnabled
          textAlignVertical="top"
          style={[text, styles.script]}
          maxLength={MAX_SCRIPT}
          value={script}
          placeholder={'رضا: سلام، به پادکست ما خوش آمدید.\nامیر: سلام رضا!'}
          onChangeText={setScript}
          onSelectionChange={(e) => {
            cursor.current = e.nativeEvent.selection.end;
          }}
        />
        <ChipLine>
          {hosts.map((voice: Voice) => (
            <Chip key={voice.id} icon="plus" title={voice.label} label={`Add ${voice.label} line`} onPress={() => addToEnd(`${voice.scriptName}: `)} />
          ))}
          <Chip icon="clock" title="Pause" label="Add pause" onPress={() => setPausing(true)} />
          <Chip icon="list" title="Chapter" label="Add chapter" onPress={() => addToEnd(`${CHAPTER_TAG}\n`)} />
        </ChipLine>
        {!empty && (
          <View style={styles.facts}>
            <Text style={[styles.fact, { color: theme.muted }]}>
              {`${stats.words.toLocaleString()} words · ${roughly(stats.seconds)}${share ? `\n${share}` : ''}`}
            </Text>
            {problems.length > 0 && (
              <Button
                icon="alert"
                title={problems.length === 1 ? '1 thing to check' : `${problems.length} things to check`}
                onPress={() => setChecking(true)}
              />
            )}
          </View>
        )}
      </View>
      {saved && <Note>{saved}</Note>}
      {error && <Note error>{error}</Note>}
      <SoundSettings api={api} sound={draft.sound} speed={draft.speed} onChange={edit} />
      <Note>
        {isOnline
          ? 'With vowel marks, you can check and correct them before the audio is made. Without, your text is read exactly as written.'
          : 'The audio is made when the server can be reached again. Vowel marks are added for you, and you can correct them afterwards.'}
      </Note>
      {menu && (
        <Sheet title="Script" onClose={() => setMenu(false)}>
          <Action icon="download" title="Import a file" detail="A .txt or .docx file" busy={busy === 'file'} disabled={!isOnline} onPress={importFile} />
          <Action icon="share" title="Export as text" disabled={empty} onPress={() => shareText(draft.title, 'txt', script).catch((e) => setError(messageOf(e)))} />
          <Action icon="copy" title="Save as template" disabled={empty} onPress={saveTemplate} />
        </Sheet>
      )}
      {pausing && <PauseSheet onPick={addPause} onClose={() => setPausing(false)} />}
      {checking && (
        <Sheet title="Things to check" onClose={() => setChecking(false)}>
          {problems.map(({ line, text: what }, i) => (
            <Card key={i}>
              <Note>{what}</Note>
              <Row>
                <Button title={`Go to line ${line}`} onPress={() => goToLine(line)} />
              </Row>
            </Card>
          ))}
        </Sheet>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  editor: { gap: 6 },
  tools: { flexDirection: 'row', alignItems: 'center' },
  label: { flex: 1, fontSize: 14, fontWeight: '500' },
  script: { height: 340 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  fact: { fontSize: 14, lineHeight: 21, flexShrink: 1 },
});
