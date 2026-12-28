import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Action, Button, Card, Empty, Heading, IconButton, Note, Row, Screen, Sheet } from '@/components/ui';
import { useAppState } from '@/lib/app-state';
import { confirm, confirmDelete } from '@/lib/confirm';
import { deleteDraft, drafts, isBlank, newDraft, outbox, templates, type Draft, type Waiting } from '@/lib/device';
import { roughly } from '@/lib/format';
import { refreshLibrary, sendWaiting } from '@/lib/library';
import { statsOf } from '@/lib/script-check';
import { hostsOf } from '@/lib/sound';
import { startDraft } from '@/lib/start-draft';
import { TEMPLATES } from '@/lib/templates';
import { useTheme } from '@/lib/theme';

const firstLine = (script: string) => script.split('\n').find((line) => line.trim() && !line.trim().startsWith('#'))?.trim() ?? '';

export default function Drafts() {
  const theme = useTheme();
  const { api, voices } = useAppState();
  const list = drafts.use().filter((d) => !isBlank(d)).sort((a, b) => b.updated - a.updated);
  const waiting = outbox.use();
  const own = templates.use();
  const [choosing, setChoosing] = useState(false);

  const again = (item: Waiting) => {
    // The person has seen the message, so an edit now goes over what is on the server.
    outbox.set((old) =>
      old.map((x) => (x.id !== item.id ? x : x.kind === 'update' ? { ...x, error: null, revision: null } : { ...x, error: null })),
    );
    sendWaiting(api).then(() => refreshLibrary(api)).catch(() => {});
  };
  const drop = (id: string) => outbox.set((old) => old.filter((x) => x.id !== id));
  const toDraft = ({ id, title, script, speed, sound }: Waiting) => {
    const draft = newDraft({ title, script, speed, sound });
    drop(id);
    router.push({ pathname: '/new', params: { draft } });
  };
  const about = (draft: Draft) => {
    const { words, seconds } = statsOf(draft.script, hostsOf(voices, draft.sound), draft.speed, draft.sound);
    return `${words} words · ${roughly(seconds)} · ${new Date(draft.updated).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
  };

  return (
    <Screen title="Drafts" action={<Button kind="primary" icon="plus" title="New draft" onPress={() => startDraft()} />}>
      {waiting.length > 0 && (
        <>
          <Heading>Waiting to be sent</Heading>
          {waiting.map((item) => (
            <Card key={item.id}>
              <Text style={[styles.title, { color: theme.text }]}>{item.title || 'Untitled'}</Text>
              <Note error={item.error !== null}>
                {item.error ??
                  (item.kind === 'create'
                    ? 'The audio is made as soon as the server can be reached.'
                    : 'Your changes are sent as soon as the server can be reached.')}
              </Note>
              <Row>
                {item.error && <Button title={item.kind === 'update' ? 'Send anyway' : 'Try again'} onPress={() => again(item)} />}
                <Button title="Turn into a draft" onPress={() => toDraft(item)} />
                <Button kind="danger" title="Discard" onPress={() => confirm('Discard this work?', 'Discard', () => drop(item.id))} />
              </Row>
            </Card>
          ))}
        </>
      )}
      {list.length === 0 && waiting.length === 0 && (
        <Empty icon="pen" title="No drafts">
          <Note>Everything you write is kept here until you make it into an episode. No connection needed.</Note>
        </Empty>
      )}
      {waiting.length > 0 && list.length > 0 && <Heading>Not finished</Heading>}
      {list.map((draft) => {
        const title = draft.title || firstLine(draft.script) || 'Untitled';
        return (
          <View key={draft.id} style={[styles.draft, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Draft ${title}`}
              onPress={() => router.push({ pathname: '/new', params: { draft: draft.id } })}
              style={styles.text}>
              <Text numberOfLines={1} style={[styles.title, { color: theme.text }]}>
                {title}
              </Text>
              <Text style={{ color: theme.muted }}>{about(draft)}</Text>
            </Pressable>
            <IconButton icon="trash" danger label={`Delete draft ${title}`} onPress={() => confirmDelete('Delete this draft?', () => deleteDraft(draft.id))} />
          </View>
        );
      })}
      <Row>
        <Button icon="text" title="Start from a template" onPress={() => setChoosing(true)} />
      </Row>
      {choosing && (
        <Sheet title="Templates" onClose={() => setChoosing(false)}>
          {[...TEMPLATES, ...own].map((template) => {
            const isOwn = own.includes(template);
            return (
              <View key={template.id} style={styles.template}>
                <View style={styles.text}>
                  <Action
                    icon="text"
                    title={template.name}
                    detail={isOwn ? 'Your template' : undefined}
                    onPress={() => {
                      setChoosing(false);
                      startDraft({ script: template.script });
                    }}
                  />
                </View>
                {isOwn && (
                  <IconButton
                    icon="trash"
                    danger
                    label={`Delete template ${template.name}`}
                    onPress={() => confirmDelete('Delete this template?', () => templates.set((old) => old.filter((t) => t.id !== template.id)))}
                  />
                )}
              </View>
            );
          })}
          <Note>To add your own, open a draft and choose Save as template.</Note>
        </Sheet>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  draft: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 16, padding: 14 },
  title: { fontSize: 17, lineHeight: 28, fontWeight: '600', textAlign: 'left' },
  text: { flex: 1 },
  template: { flexDirection: 'row', alignItems: 'center' },
});
