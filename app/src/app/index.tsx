import { router } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { Button, Card, Note, Row, Screen } from '@/components/ui';
import type { Episode } from '@/lib/api';
import { useAppState } from '@/lib/app-state';
import { describe } from '@/lib/format';
import { useTheme } from '@/lib/theme';
import { usePoll } from '@/lib/use-poll';

const anyRunning = (list: Episode[]) => list.some((e) => e.status === 'queued' || e.status === 'running');

export default function Episodes() {
  const { api, connection } = useAppState();
  const theme = useTheme();
  const connected = Boolean(connection.url && connection.code);
  const load = useCallback(() => (connected ? api.episodes() : Promise.resolve([])), [api, connected]);
  const { data, error, reload } = usePoll(load, anyRunning);

  return (
    <Screen>
      <Row>
        <Button kind="primary" title="New episode" disabled={!connected} onPress={() => router.push('/new')} />
        <Button title="Settings" onPress={() => router.push('/settings')} />
      </Row>
      {!connected && (
        <Note>
          {connection.url ? 'Enter your access code in Settings to start.' : 'Add your server address and access code in Settings to start.'}
        </Note>
      )}
      {error && (
        <>
          <Note error>{error}</Note>
          <Row>
            <Button title="Try again" onPress={reload} />
          </Row>
        </>
      )}
      {connected && !error && data?.length === 0 && <Note>No episodes yet. Write a script to create your first one.</Note>}
      {data?.map((episode) => (
        <Pressable
          key={episode.id}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/episode/[id]', params: { id: episode.id } })}>
          <Card>
            <Text style={[styles.title, { color: theme.text }]}>{episode.title || 'Untitled'}</Text>
            <Text style={{ color: episode.status === 'failed' ? theme.danger : theme.muted }}>
              {describe(episode)} · {new Date(episode.created * 1000).toLocaleDateString()}
            </Text>
          </Card>
        </Pressable>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({ title: { fontSize: 18, fontWeight: '600' } });
