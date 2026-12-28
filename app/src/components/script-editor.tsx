import { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FindReplace } from '@/components/find-replace';
import { PauseSheet } from '@/components/pause-sheet';
import { Button, Card, Chip, Field, Note, Row, Sheet } from '@/components/ui';
import { WordEditor } from '@/components/word-editor';
import type { Api, Sound } from '@/lib/api';
import { useAppState } from '@/lib/app-state';
import { messageOf } from '@/lib/format';
import { splitWords, withoutEzafe } from '@/lib/marks';
import {
  addPauseAfter, insertAt, joinLines, joinParts, parseLines, setHost, splitParts, type Part,
} from '@/lib/script';
import { hostsOf } from '@/lib/sound';
import { useScriptText, useTheme } from '@/lib/theme';
import { usePreview } from '@/lib/use-preview';

type Props = {
  api: Api;
  script: string;
  /** Words that differ from this text are highlighted. */
  original: string;
  hint: string;
  speed: number;
  sound: Sound;
  onChange: (script: string) => void;
};
type Target = { line: number; part: number };
type Open = ({ kind: 'word' | 'pause' } & Target) | { kind: 'host'; line: number };

export function ScriptEditor({ api, script, original, hint, speed, sound, onChange }: Props) {
  const theme = useTheme();
  const text = useScriptText();
  const { voices } = useAppState();
  const hosts = useMemo(() => hostsOf(voices, sound), [voices, sound]);
  const [asText, setAsText] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [finding, setFinding] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cursor = useRef<number | null>(null);
  const preview = usePreview(api, speed, sound);
  const lines = useMemo(
    () => parseLines(script, hosts).map((line) => ({ ...line, parts: splitParts(line.text) })),
    [script, hosts],
  );
  const known = useMemo(() => new Set(splitWords(original)), [original]);

  const close = () => setOpen(null);
  const change = (next: string) => {
    preview.stop();
    onChange(next);
  };
  const setParts = (index: number, parts: Part[]) => {
    change(joinLines(lines.map((line, i) => (i === index ? { ...line, text: joinParts(parts) } : line))));
    close();
  };
  const setPart = ({ line, part }: Target, text: string) =>
    setParts(line, lines[line].parts.map((old, i) => (i === part ? { ...old, text } : old)));

  const saveWord = async (target: Target, word: string, remember: boolean) => {
    setPart(target, word);
    setError(null);
    if (!remember) return;
    try {
      await api.saveWord(withoutEzafe(word));
    } catch (e) {
      setError(`The word was changed here but not remembered. ${messageOf(e)}`);
    }
  };

  return (
    <>
      <Row>
        <Chip icon="check" title="Fix words" selected={!asText} onPress={() => setAsText(false)} />
        <Chip
          icon="pen"
          title="Edit text"
          selected={asText}
          onPress={() => {
            preview.stop();
            setAsText(true);
          }}
        />
        <Chip icon="search" title="Find and replace" selected={finding} onPress={() => setFinding(!finding)} />
      </Row>
      {finding && <FindReplace script={script} hosts={hosts} onChange={change} />}
      {asText ? (
        <>
          <Field
            label="Script"
            persian
            multiline
            textAlignVertical="top"
            style={[text, styles.input]}
            maxLength={20_000}
            value={script}
            onChangeText={onChange}
            onSelectionChange={(e) => {
              cursor.current = e.nativeEvent.selection.end;
            }}
          />
          <Row>
            <Button
              title="Add pause"
              onPress={() => setPausing(true)}
            />
          </Row>
          {pausing && (
            <PauseSheet
              onClose={() => setPausing(false)}
              onPick={(tag) => {
                setPausing(false);
                onChange(insertAt(script, Math.min(cursor.current ?? script.length, script.length), tag));
              }}
            />
          )}
        </>
      ) : (
        <>
          <Note>{hint}</Note>
          {lines.map((line, i) => {
            if (line.chapter) {
              return (
                <Text key={i} accessibilityRole="header" style={[text, styles.chapter, { color: theme.text }]}>
                  {line.chapter}
                </Text>
              );
            }
            if (!line.text.trim()) return null;
            const active = preview.active?.key === i ? preview.active : null;
            const readable = line.parts.some((part) => part.kind === 'word') || /[a-z0-9]/i.test(line.text);
            return (
              <Card key={i}>
                <View style={styles.head}>
                  {line.voice && (
                    <Chip
                      icon="mic"
                      title={line.voice.label}
                      label={`Line ${i + 1}, host ${line.voice.label}. Change host`}
                      onPress={() => setOpen({ kind: 'host', line: i })}
                    />
                  )}
                  {readable && line.voice && (
                    <Button
                      icon={active ? 'stop' : 'play'}
                      title={active ? 'Stop' : 'Listen'}
                      label={active ? `Stop line ${i + 1}` : `Listen to line ${i + 1}`}
                      busy={active?.loading}
                      onPress={() => (active ? preview.stop() : preview.play(i, `${line.voice!.scriptName}: ${line.text}`))}
                    />
                  )}
                </View>
                <Text style={[text, { color: theme.text }]}>
                  {line.parts.map((part, j) =>
                    part.kind === 'other' ? (
                      part.text
                    ) : (
                      <Text
                        key={j}
                        accessibilityRole="button"
                        onPress={() => setOpen({ kind: part.kind as 'word' | 'pause', line: i, part: j })}
                        style={
                          part.kind === 'pause'
                            ? { color: theme.accent, fontWeight: '600' }
                            : !known.has(part.text) && { backgroundColor: theme.highlight }
                        }>
                        {part.text}
                      </Text>
                    ),
                  )}
                </Text>
              </Card>
            );
          })}
        </>
      )}
      {(error ?? preview.error) && <Note error>{error ?? preview.error}</Note>}
      {open?.kind === 'word' && (
        <WordEditor
          word={lines[open.line].parts[open.part].text}
          onCancel={close}
          onSave={(word, remember) => saveWord(open, word, remember)}
          onAddPause={() => setParts(open.line, addPauseAfter(lines[open.line].parts, open.part, 2))}
        />
      )}
      {open?.kind === 'pause' && (
        <PauseSheet current={lines[open.line].parts[open.part].text} onPick={(tag) => setPart(open, tag)} onClose={close}>
          <Row>
            <Button kind="danger" title="Remove pause" onPress={() => setPart(open, '')} />
          </Row>
        </PauseSheet>
      )}
      {open?.kind === 'host' && (
        <Sheet title="Who reads this line?" onClose={close}>
          <Row>
            {hosts.map((voice) => (
              <Button
                key={voice.id}
                title={voice.label}
                label={`Give to ${voice.label}`}
                selected={lines[open.line].voice?.id === voice.id}
                onPress={() => {
                  change(joinLines(setHost(lines, open.line, voice)));
                  close();
                }}
              />
            ))}
          </Row>
        </Sheet>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  input: { height: 400 },
  head: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  chapter: { fontWeight: '700' },
});
