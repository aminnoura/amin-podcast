import { useMemo, useState } from 'react';

import { Button, Card, Field, Note, Row } from '@/components/ui';
import type { Voice } from '@/lib/api';
import { replaceAll } from '@/lib/script';

type Props = { script: string; voices: Voice[]; onChange: (script: string) => void };

export function FindReplace({ script, voices, onChange }: Props) {
  const [find, setFind] = useState('');
  const [replacement, setReplacement] = useState('');
  const [done, setDone] = useState<number | null>(null);
  const result = useMemo(() => replaceAll(script, voices, find, replacement.trim()), [script, voices, find, replacement]);

  const edit = (set: (text: string) => void) => (text: string) => {
    set(text);
    setDone(null);
  };
  return (
    <Card>
      <Field label="Find" persian value={find} onChangeText={edit(setFind)} />
      <Field label="Replace with" persian value={replacement} onChangeText={edit(setReplacement)} />
      <Note>
        {done !== null
          ? `Replaced ${done}.`
          : find.trim()
            ? `Found ${result.count}.`
            : 'Finds whole words. Leave out the vowel marks to find a word with any marks.'}
      </Note>
      <Row>
        <Button
          title="Replace all"
          disabled={!result.count || !replacement.trim()}
          onPress={() => {
            onChange(result.script);
            setDone(result.count);
          }}
        />
      </Row>
    </Card>
  );
}
