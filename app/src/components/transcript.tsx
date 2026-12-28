import { useEffect, useMemo, useRef } from 'react';
import { ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';

import { useEpisodePosition } from '@/components/player';
import type { Track } from '@/lib/player';
import { useScriptText, useTheme } from '@/lib/theme';
import { blocksOf, currentIndex } from '@/lib/timeline';

/** The script beside the audio: the current sentence is marked, and a tap jumps to a sentence. */
export function Transcript({ track }: { track: Track }) {
  const theme = useTheme();
  const text = useScriptText();
  const { timeline } = track;
  const { position, seek } = useEpisodePosition(track);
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
    <ScrollView
      ref={scroll}
      nestedScrollEnabled
      style={[styles.box, { borderColor: theme.border, backgroundColor: theme.card }]}
      contentContainerStyle={styles.content}>
      {blocks.map(({ chapters, first, sentences }, i) => (
        <View key={first} onLayout={(e) => tops.current.set(i, e.nativeEvent.layout.y)}>
          {chapters.map((chapter) => (
            <Text key={chapter.title} accessibilityRole="header" style={[text, styles.chapter, { color: theme.accent }]}>
              {chapter.title}
            </Text>
          ))}
          <Text style={[text, { color: theme.text }]}>
            {sentences.map((sentence, j) => (
              <Text
                key={sentence.start}
                accessibilityRole="button"
                aria-selected={first + j === current}
                onPress={() => seek(sentence.start)}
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
  box: { maxHeight: 460, borderWidth: 1, borderRadius: 16 },
  content: { padding: 16, gap: 8 },
  chapter: { fontWeight: '700' },
});
