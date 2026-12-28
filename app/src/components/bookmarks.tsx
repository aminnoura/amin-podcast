import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useEpisodePosition } from '@/components/player';
import { Button, Card, Empty, Field, IconButton, Note, Row, Sheet } from '@/components/ui';
import { bookmarks, setBookmarks, type Bookmark } from '@/lib/device';
import { clock } from '@/lib/format';
import type { Track } from '@/lib/player';
import { useTheme } from '@/lib/theme';

export function Bookmarks({ track }: { track: Track }) {
  const theme = useTheme();
  const { seek } = useEpisodePosition(track);
  const list = bookmarks.use()[track.id] ?? [];
  const [editing, setEditing] = useState<Bookmark | null>(null);

  if (!list.length) {
    return (
      <Empty icon="bookmark" title="No bookmarks yet">
        <Note>Tap the bookmark button in the player to remember a moment. You can add a note to it here.</Note>
      </Empty>
    );
  }
  return (
    <>
      {list.map((item) => (
        <Card key={item.id}>
          <View style={styles.row}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Go to ${clock(item.at)}`}
              onPress={() => seek(item.at)}
              style={styles.text}>
              <Text style={[styles.time, { color: theme.accent }]}>{clock(item.at)}</Text>
              {item.note !== '' && <Text style={[styles.note, { color: theme.text }]}>{item.note}</Text>}
            </Pressable>
            <IconButton icon="pen" label={`Edit the note at ${clock(item.at)}`} onPress={() => setEditing(item)} />
          </View>
        </Card>
      ))}
      {editing && (
        <Sheet title={`Bookmark at ${clock(editing.at)}`} keepOpen onClose={() => setEditing(null)}>
          <Field
            label="Note"
            multiline
            maxLength={500}
            style={styles.input}
            value={editing.note}
            onChangeText={(note) => setEditing({ ...editing, note })}
          />
          <Row>
            <Button
              kind="primary"
              title="Save note"
              onPress={() => {
                setBookmarks(track.id, (old) => old.map((b) => (b.id === editing.id ? { ...editing, note: editing.note.trim() } : b)));
                setEditing(null);
              }}
            />
            <Button
              kind="danger"
              title="Remove bookmark"
              onPress={() => {
                setBookmarks(track.id, (old) => old.filter((b) => b.id !== editing.id));
                setEditing(null);
              }}
            />
          </Row>
        </Sheet>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  text: { flex: 1, gap: 4 },
  time: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  note: { fontSize: 16, lineHeight: 28 },
  input: { minHeight: 110, textAlignVertical: 'top' },
});
