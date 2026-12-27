import { useState } from 'react';

import { Button, Field, Note, Row, Sheet } from '@/components/ui';
import { messageOf } from '@/lib/format';

type Props = { title: string; onSave: (title: string) => Promise<void>; onCancel: () => void };

export function RenameSheet({ title, onSave, onCancel }: Props) {
  const [text, setText] = useState(title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave(text.trim());
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <Sheet onClose={onCancel}>
      <Field label="New title" value={text} maxLength={200} onChangeText={setText} />
      {error && <Note error>{error}</Note>}
      <Row>
        <Button kind="primary" title="Save title" busy={busy} disabled={!text.trim()} onPress={save} />
        <Button title="Cancel" disabled={busy} onPress={onCancel} />
      </Row>
    </Sheet>
  );
}
