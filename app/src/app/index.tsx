import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { Button, Card, Field, Note, Row, Screen } from '@/components/ui';
import type { Episode } from '@/lib/api';
import { useAppState } from '@/lib/app-state';
import { describe } from '@/lib/format';
import { SORTS, organise, type Sort } from '@/lib/organise';
import { usePref } from '@/lib/prefs';
import { useTheme } from '@/lib/theme';
import { usePoll } from '@/lib/use-poll';

const anyRunning = (list: Episode[]) => list.some((e) => e.status === 'queued' || e.status === 'running');

export default function Episodes() {
  const { api, connection } = useAppState();
  const theme = useTheme();
  const connected = Boolean(connection.url && connection.code);
  const load = useCallback(() => (connected ? api.episodes() : Promise.resolve([])), [api, connected]);
  const { data, error, reload } = usePoll(load, anyRunning);
  const [search, setSearch] = useState('');
  const [sort, setSort] = usePref<Sort>('sort', 'newest');
  const shown = useMemo(() => organise(data ?? [], search, sort), [data, search, sort]);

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
      {data !== null && (data.length > 1 || search !== '') && (
        <>
          <Field label="Search titles" value={search} onChangeText={setSearch} autoCorrect={false} />
          <Row>
            {SORTS.map(({ sort: value, label }) => (
              <Button key={value} title={label} label={`Sort by ${label}`} selected={sort === value} onPress={() => setSort(value)} />
            ))}
          </Row>
          {shown.length === 0 && <Note>No episode title matches.</Note>}
        </>
      )}
      {shown.map((episode) => (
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
