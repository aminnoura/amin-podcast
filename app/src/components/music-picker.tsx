import { useState } from 'react';

import { Button, Card, Note, Row, Sheet } from '@/components/ui';
import type { Api, Track } from '@/lib/api';
import { confirmDelete } from '@/lib/confirm';
import { clock, messageOf } from '@/lib/format';
import { pickFile } from '@/lib/pick-file';

type Props = {
  api: Api;
  tracks: Track[];
  selected: string | null;
  onTracks: (tracks: Track[]) => void;
  onSelect: (id: string | null) => void;
  onCancel: () => void;
};

export function MusicPicker({ api, tracks, selected, onTracks, onSelect, onCancel }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const attempt = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };
  const upload = () =>
    attempt(async () => {
      const file = await pickFile('music');
      if (file) onTracks([...tracks, await api.addMusic(file.name, file.data)]);
    });
  const remove = (track: Track) =>
    confirmDelete(`Delete ${track.name} from the server?`, () =>
      attempt(async () => {
        await api.deleteMusic(track.id);
        onTracks(tracks.filter((other) => other.id !== track.id));
      }),
    );

  return (
    <Sheet onClose={onCancel}>
      <Row>
        <Button title="No music" selected={selected === null} onPress={() => onSelect(null)} />
        <Button title="Upload music" busy={busy} onPress={upload} />
      </Row>
      <Note>MP3, WAV or FLAC, up to 30 MB and 10 minutes. An intro or outro uses the first 20 seconds.</Note>
      {tracks.map((track) => (
        <Card key={track.id}>
          <Note>{`${track.name} · ${clock(track.seconds)}`}</Note>
          <Row>
            <Button
              title="Use"
              label={`Use ${track.name}`}
              selected={selected === track.id}
              onPress={() => onSelect(track.id)}
            />
            {selected !== track.id && (
              <Button kind="danger" title="Delete" label={`Delete ${track.name}`} disabled={busy} onPress={() => remove(track)} />
            )}
          </Row>
        </Card>
      ))}
      {error && <Note error>{error}</Note>}
      <Row>
        <Button title="Cancel" onPress={onCancel} />
      </Row>
    </Sheet>
  );
}
