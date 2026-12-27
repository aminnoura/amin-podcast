import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Button, Note, Row } from '@/components/ui';
import { MARKS, fromLetters, hasMarks, toLetters, withoutEzafe } from '@/lib/marks';
import { useTheme } from '@/lib/theme';

type Props = { word: string; onCancel: () => void; onSave: (word: string, remember: boolean) => void };

export function WordEditor({ word, onCancel, onSave }: Props) {
  const theme = useTheme();
  const [letters, setLetters] = useState(() => toLetters(word));
  const [selected, setSelected] = useState(0);
  const [remember, setRemember] = useState(false);
  const result = fromLetters(letters);
  const canRemember = hasMarks(withoutEzafe(result));

  const setMark = (mark: string) =>
    setLetters((old) => old.map((letter, i) => (i === selected ? { ...letter, marks: mark } : letter)));

  return (
    <Modal transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: theme.background }]}>
          <ScrollView contentContainerStyle={styles.content}>
            <Text style={[styles.word, { color: theme.text }]}>{result}</Text>
            <Note>Tap a letter, then the vowel that follows it. For ezafe, put e on the last letter.</Note>
            <View style={styles.letters}>
              {letters.map((letter, i) =>
                letter.base === '\u200c' ? null : (
                  <Pressable
                    key={i}
                    accessibilityRole="button"
                    accessibilityLabel={`Letter ${letter.base}`}
                    accessibilityState={{ selected: i === selected }}
                    onPress={() => setSelected(i)}
                    style={[
                      styles.letter,
                      { backgroundColor: theme.card, borderColor: i === selected ? theme.accent : theme.border },
                    ]}>
                    <Text style={[styles.letterText, { color: theme.text }]}>{letter.base + letter.marks}</Text>
                  </Pressable>
                ),
              )}
            </View>
            <Row>
              {MARKS.map(({ mark, label, name }) => (
                <Button
                  key={mark}
                  title={`ـ${mark}  ${label}`}
                  label={`Vowel ${label}, ${name}`}
                  selected={letters[selected]?.marks === mark}
                  onPress={() => setMark(mark)}
                />
              ))}
              <Button title="No mark" onPress={() => setMark('')} />
            </Row>
            <View style={styles.remember}>
              <Switch
                accessibilityLabel="Remember for later scripts"
                value={remember && canRemember}
                disabled={!canRemember}
                onValueChange={setRemember}
              />
              <Text style={[styles.rememberText, { color: theme.text }]}>Remember for later scripts</Text>
            </View>
            <Row>
              <Button kind="primary" title="Use this" onPress={() => onSave(result, remember && canRemember)} />
              <Button title="Cancel" onPress={onCancel} />
            </Row>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 16 },
  sheet: { borderRadius: 16, width: '100%', maxWidth: 480, maxHeight: '90%', alignSelf: 'center' },
  content: { padding: 20, gap: 16 },
  word: { fontSize: 34, lineHeight: 64, textAlign: 'center', writingDirection: 'rtl' },
  letters: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  letter: { minWidth: 44, minHeight: 56, borderWidth: 2, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  letterText: { fontSize: 24, lineHeight: 44 },
  remember: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rememberText: { fontSize: 16, flexShrink: 1 },
});
