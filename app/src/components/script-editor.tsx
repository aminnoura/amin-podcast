import { useMemo, useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { Button, Card, Field, Note, Row } from '@/components/ui';
import { WordEditor } from '@/components/word-editor';
import type { Api } from '@/lib/api';
import { messageOf } from '@/lib/format';
import { splitWords, withoutEzafe } from '@/lib/marks';
import { useTheme } from '@/lib/theme';

type Props = {
  api: Api;
  script: string;
  /** Words that differ from this text are highlighted. */
  original: string;
  hint: string;
  onChange: (script: string) => void;
};

export function ScriptEditor({ api, script, original, hint, onChange }: Props) {
  const theme = useTheme();
  const [asText, setAsText] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const parts = useMemo(() => splitWords(script), [script]);
  const known = useMemo(() => new Set(splitWords(original)), [original]);

  const saveWord = async (word: string, remember: boolean) => {
    onChange(parts.map((part, i) => (i === editing ? word : part)).join(''));
    setEditing(null);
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
        <Button title="Fix words" selected={!asText} onPress={() => setAsText(false)} />
        <Button title="Edit text" selected={asText} onPress={() => setAsText(true)} />
      </Row>
      {asText ? (
        <Field
          label="Script"
          persian
          multiline
          textAlignVertical="top"
          style={styles.input}
          maxLength={20_000}
          value={script}
          onChangeText={onChange}
        />
      ) : (
        <>
          <Note>{hint}</Note>
          <Card>
            <Text style={[styles.script, { color: theme.text }]}>
              {parts.map((part, i) =>
                i % 2 ? (
                  <Text
                    key={i}
                    accessibilityRole="button"
                    onPress={() => setEditing(i)}
                    style={!known.has(part) ? { backgroundColor: theme.highlight } : undefined}>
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
      {editing !== null && <WordEditor word={parts[editing]} onCancel={() => setEditing(null)} onSave={saveWord} />}
    </>
  );
}

const styles = StyleSheet.create({
  input: { height: 400 },
  script: { fontSize: 20, lineHeight: 42, writingDirection: 'rtl', textAlign: 'right' },
});
