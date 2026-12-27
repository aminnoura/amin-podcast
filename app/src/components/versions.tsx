import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { Button, Card, Note, Row, Sheet } from '@/components/ui';
import type { Api, FullEpisode, Version } from '@/lib/api';
import { messageOf } from '@/lib/format';
import { useTheme } from '@/lib/theme';

type Props = { api: Api; episode: FullEpisode; onRestore: (script: string) => void };

export function Versions({ api, episode, onRestore }: Props) {
  const theme = useTheme();
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!episode.revision) return null;

  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      setVersions((await api.versions(episode.id)).filter((v) => v.script !== episode.script));
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };
  const close = () => setVersions(null);

  return (
    <>
      <Row>
        <Button title="Earlier versions" busy={busy} onPress={open} />
      </Row>
      {error && <Note error>{error}</Note>}
      {versions && (
        <Sheet onClose={close}>
          <Note>
            {versions.length
              ? 'Restoring puts the old text in the editor. The audio changes when you press Update audio.'
              : 'There are no earlier versions of this script.'}
          </Note>
          {versions.map((version) => (
            <Card key={version.saved}>
              <Note>{`Replaced ${new Date(version.saved * 1000).toLocaleString()}`}</Note>
              <Text numberOfLines={3} style={[styles.script, { color: theme.text }]}>
                {version.script}
              </Text>
              <Row>
                <Button
                  title="Restore"
                  onPress={() => {
                    onRestore(version.script);
                    close();
                  }}
                />
              </Row>
            </Card>
          ))}
          <Row>
            <Button title="Close" onPress={close} />
          </Row>
        </Sheet>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  script: { fontSize: 16, lineHeight: 32, writingDirection: 'rtl', textAlign: 'right' },
});
