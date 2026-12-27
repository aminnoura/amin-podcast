import { useEffect, useMemo, useRef } from 'react';
import { ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';

import type { Timeline } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { blocksOf, currentIndex } from '@/lib/timeline';

type Props = { timeline: Timeline; position: number; onSeek: (seconds: number) => void };

/** The script beside the audio: the current sentence is marked, and a tap jumps to a sentence. */
export function Transcript({ timeline, position, onSeek }: Props) {
  const theme = useTheme();
  const scroll = useRef<ScrollViewInstance>(null);
  const tops = useRef(new Map<number, number>());
  const blocks = useMemo(() => blocksOf(timeline), [timeline]);
  const current = currentIndex(timeline.sentences, position);
  const block = blocks.findLastIndex((b) => b.first <= current);

  useEffect(() => {
    const top = tops.current.get(block);
    if (top !== undefined) scroll.current?.scrollTo({ y: Math.max(0, top - 60), animated: true });
  }, [block]);

  return (
    <ScrollView ref={scroll} nestedScrollEnabled style={[styles.box, { borderColor: theme.border }]} contentContainerStyle={styles.content}>
      {blocks.map(({ chapters, first, sentences }, i) => (
        <View key={first} onLayout={(e) => tops.current.set(i, e.nativeEvent.layout.y)}>
          {chapters.map((chapter) => (
            <Text key={chapter.title} accessibilityRole="header" style={[styles.chapter, { color: theme.accent }]}>
              {chapter.title}
            </Text>
          ))}
          <Text style={[styles.text, { color: theme.text }]}>
            {sentences.map((sentence, j) => (
              <Text
                key={sentence.start}
                accessibilityRole="button"
                aria-selected={first + j === current}
                onPress={() => onSeek(sentence.start)}
                style={first + j === current && { backgroundColor: theme.highlight }}>
                {`${sentence.text} `}
              </Text>
            ))}
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  box: { maxHeight: 340, borderWidth: 1, borderRadius: 10 },
  content: { padding: 12, gap: 8 },
  chapter: { fontSize: 18, fontWeight: '700', lineHeight: 36, writingDirection: 'rtl', textAlign: 'right' },
  text: { fontSize: 18, lineHeight: 38, writingDirection: 'rtl', textAlign: 'right' },
});
