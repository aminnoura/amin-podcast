import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { EpisodeRow } from '@/components/episode-row';
import { Button, Chip, ChipLine, Empty, Field, Heading, IconButton, Note, Row, Screen, Sheet } from '@/components/ui';
import { isUnreachable } from '@/lib/api';
import { useAppState } from '@/lib/app-state';
import { copies, downloads, favourites, heard, library, type LocalEpisode } from '@/lib/device';
import { readCopy, refreshLibrary } from '@/lib/library';
import { FILTERS, SORTS, isStarted, organise, type Filter, type Sort } from '@/lib/organise';
import { usePlayer } from '@/lib/player';
import { plainText } from '@/lib/sound';
import { startDraft } from '@/lib/start-draft';
import { createStore } from '@/lib/store';
import { usePoll } from '@/lib/use-poll';

const sorting = createStore<Sort>('newest', 'sort');
const keepGoing = (list: LocalEpisode[]) => list.some((e) => e.status === 'queued' || e.status === 'running');

/** The scripts on this device, read when a search needs them. */
function useTexts(wanted: boolean) {
  const kept = copies.use();
  const [texts, setTexts] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!wanted) return;
    let active = true;
    Promise.all(
      Object.keys(kept).map(async (id) => [id, plainText((await readCopy(id))?.episode.script ?? '')] as const),
    ).then((found) => active && setTexts(Object.fromEntries(found)));
    return () => {
      active = false;
    };
  }, [wanted, kept]);
  return texts;
}

export default function Episodes() {
  const { api, connection, connected } = useAppState();
  const load = useCallback(() => (connected ? refreshLibrary(api) : Promise.resolve([])), [api, connected]);
  const { error, problem, reload } = usePoll(load, { keepGoing });
  const list = library.use();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const sort = sorting.use();
  const [sortOpen, setSortOpen] = useState(false);
  const texts = useTexts(search.trim() !== '');
  const states = heard.use();
  const starred = favourites.use();
  const kept = downloads.use();
  const shown = useMemo(
    () => organise(list ?? [], search, sort, filter, texts),
    // The filters look at the last three.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list, search, sort, filter, texts, states, starred, kept],
  );
  const { track } = usePlayer();
  const latest = useMemo(
    () =>
      (list ?? [])
        .filter((e) => e.status === 'done' && isStarted(states[e.id]))
        .sort((a, b) => states[b.id].when - states[a.id].when)
        .at(0),
    [list, states],
  );
  const plain = search === '' && filter === 'all';
  // The player bar already offers to continue the one that is open.
  const next = plain && !track && (list?.length ?? 0) > 1 ? latest : undefined;

  return (
    <Screen title="Episodes" action={<Button kind="primary" icon="plus" title="New episode" onPress={() => startDraft()} />}>
      {!connected && (
        <Empty icon="settings" title="Connect to your server">
          <Note>{connection.url ? 'Enter your access code in Settings.' : 'Add your server address and access code in Settings.'}</Note>
          <Button title="Open Settings" onPress={() => router.navigate('/settings')} />
        </Empty>
      )}
      {error && !(isUnreachable(problem) && list) && (
        <>
          <Note error>{error}</Note>
          <Row>
            <Button title="Try again" onPress={reload} />
          </Row>
        </>
      )}
      {connected && !list && !error && <Note>Loading…</Note>}
      {connected && list?.length === 0 && !error && (
        <Empty icon="mic" title="No episodes yet">
          <Note>Write a script to create your first one.</Note>
        </Empty>
      )}
      {next && (
        <>
          <Heading>Continue listening</Heading>
          <EpisodeRow episode={next} />
          <Heading>All episodes</Heading>
        </>
      )}
      {list && list.length > 0 && (
        <>
          <View style={styles.search}>
            <View style={styles.fill}>
              <Field icon="search" label="Search titles and scripts" value={search} onChangeText={setSearch} autoCorrect={false} />
            </View>
            <IconButton icon="sort" label={`Sort: ${SORTS.find((s) => s.sort === sort)?.label}`} onPress={() => setSortOpen(true)} />
          </View>
          <ChipLine>
            {FILTERS.map(({ filter: value, label }) => (
              <Chip key={value} title={label} label={`Show ${label}`} selected={filter === value} onPress={() => setFilter(value)} />
            ))}
          </ChipLine>
          {shown.length === 0 && <Note>{search ? 'Nothing matches your search.' : 'Nothing here yet.'}</Note>}
        </>
      )}
      {shown.map(({ episode, excerpt }) =>
        episode.id === next?.id ? null : <EpisodeRow key={episode.id} episode={episode} excerpt={excerpt} />,
      )}
      {sortOpen && (
        <Sheet title="Sort by" onClose={() => setSortOpen(false)}>
          <Row>
            {SORTS.map(({ sort: value, label }) => (
              <Chip
                key={value}
                title={label}
                label={`Sort by ${label}`}
                selected={sort === value}
                onPress={() => {
                  sorting.set(value);
                  setSortOpen(false);
                }}
              />
            ))}
          </Row>
        </Sheet>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  fill: { flex: 1 },
});
