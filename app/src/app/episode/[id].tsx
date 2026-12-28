import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { Bookmarks } from '@/components/bookmarks';
import { Player } from '@/components/player';
import { RenameSheet } from '@/components/rename-sheet';
import { ScriptEditor } from '@/components/script-editor';
import { SoundSettings } from '@/components/sound-settings';
import { Transcript } from '@/components/transcript';
import { Action, Button, Card, IconButton, Note, Progress, Row, Screen, Segments, Sheet } from '@/components/ui';
import { Versions } from '@/components/versions';
import { ApiError, isUnreachable, type FullEpisode, type Sound, type Timeline } from '@/lib/api';
import { useAppState } from '@/lib/app-state';
import { confirmDelete } from '@/lib/confirm';
import { bookmarks, downloads, favourites, library, newId, online, outbox, toggleFavourite } from '@/lib/device';
import { canKeepFiles } from '@/lib/files';
import { describe, messageOf, size } from '@/lib/format';
import { activity, download, forgetEpisode, readCopy, removeDownload } from '@/lib/library';
import { usePlayer } from '@/lib/player';
import { shareAudio, shareText } from '@/lib/share';
import { DEFAULT_SOUND, sameSound } from '@/lib/sound';
import { toSrt } from '@/lib/subtitles';
import { useScriptText, useTheme } from '@/lib/theme';
import { NO_TIMELINE } from '@/lib/timeline';
import { usePoll } from '@/lib/use-poll';
import { useLocalAudio, useTrack } from '@/lib/use-track';

type Edits = { script?: string; sound?: Sound; speed?: number };
type Part = 'listen' | 'bookmarks' | 'edit';

const keepGoing = (e: FullEpisode) => e.status === 'queued' || e.status === 'running';

export default function EpisodeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useAppState();
  const theme = useTheme();
  const text = useScriptText();
  const player = usePlayer();
  const isOnline = online.use();
  const [part, setPart] = useState<Part>('listen');
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [busy, setBusy] = useState<'share' | 'update' | 'duplicate' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [edits, setEdits] = useState<Edits>({});
  const [timeline, setTimeline] = useState<{ revision: number; data: Timeline } | null>(null);

  const load = useCallback(() => api.episode(id), [api, id]);
  const kept = useCallback(async () => {
    const copy = await readCopy(id);
    if (copy) setTimeline((old) => old ?? { revision: copy.episode.revision ?? 0, data: copy.timeline });
    return copy?.episode ?? null;
  }, [id]);
  const { data: episode, error: loadError, problem, reload } = usePoll(load, { keepGoing, kept });
  const gone = problem instanceof ApiError && problem.status === 404;

  const isDone = episode?.status === 'done';
  const revision = episode?.revision ?? 0;
  useEffect(() => {
    if (!isDone) return;
    let active = true;
    // Without it the audio still plays, only without the text and chapters.
    api.timeline(id).then((data) => active && setTimeline({ revision, data })).catch(() => {});
    return () => {
      active = false;
    };
  }, [api, id, isDone, revision]);
  const data = timeline?.revision === revision ? timeline.data : NO_TIMELINE;
  const track = useTrack(episode, data);
  const local = useLocalAudio(episode);

  // The player keeps this episode open on other screens, so it needs to hear about changes.
  const { track: open, setTimeline: tellPlayer, close } = player;
  const isOpen = open?.id === id;
  const isOld = isOpen && isDone && open.revision !== revision;
  useEffect(() => {
    if (isOld) close();
    else if (isOpen && data !== NO_TIMELINE) tellPlayer(id, data);
  }, [isOpen, isOld, close, tellPlayer, id, data]);

  const starred = favourites.use().includes(id);
  const saving = activity.use()[id];
  const downloaded = downloads.use()[id];
  const marks = bookmarks.use()[id]?.length ?? 0;
  const waiting = outbox.use().some((item) => item.kind === 'update' && item.episode === id);
  const saved = useMemo(
    () => episode && { script: episode.script, speed: episode.speed, sound: { ...DEFAULT_SOUND, ...episode.sound } },
    [episode],
  );

  if (!episode || !saved || (gone && !downloaded)) {
    return (
      <Screen playerFor={id}>
        {loadError ? (
          <>
            <Note error>{gone ? 'This episode is no longer on the server.' : loadError}</Note>
            {isUnreachable(problem) && <Note>Its text was not saved on this device yet.</Note>}
            <Row>
              <Button title="Try again" onPress={reload} />
            </Row>
          </>
        ) : (
          <Note>Loading…</Note>
        )}
      </Screen>
    );
  }

  const attempt = async (kind: typeof busy, action: () => Promise<unknown>) => {
    setBusy(kind);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(null);
  };
  const next = { ...saved, ...edits };
  const changed = next.script !== saved.script || next.speed !== saved.speed || !sameSound(next.sound, saved.sound);
  const edit = (change: Edits) => setEdits((old) => ({ ...old, ...change }));
  const update = () =>
    attempt('update', async () => {
      await api.updateEpisode(id, next);
      player.track?.id === id && player.close();
      await reload();
      setEdits({});
    });
  const updateLater = () => {
    // One set of changes per episode: the newest.
    outbox.set((old) => [
      ...old.filter((x) => x.kind === 'create' || x.episode !== id),
      { id: newId(), kind: 'update', episode: id, revision, title: episode.title, ...next, added: Date.now(), error: null },
    ]);
    setEdits({});
  };
  const duplicate = () =>
    attempt('duplicate', async () => {
      const copy = await api.duplicate(id);
      setMenu(false);
      router.dismissTo('/');
      router.push({ pathname: '/episode/[id]', params: { id: copy.id } });
    });
  const remove = () =>
    confirmDelete('Delete this episode?', () =>
      attempt(null, async () => {
        if (!gone) await api.deleteEpisode(id);
        if (player.track?.id === id) player.close();
        router.dismissTo('/');
        await forgetEpisode(id);
      }),
    );
  const making = keepGoing(episode);
  const canEdit = !making && !gone;

  return (
    <Screen
      playerFor={id}
      footer={
        canEdit && changed ? (
          <>
            {isOnline ? (
              <Button kind="primary" title="Update audio" busy={busy === 'update'} disabled={!next.script.trim()} onPress={update} />
            ) : (
              <Button kind="primary" title="Update when online" disabled={!next.script.trim()} onPress={updateLater} />
            )}
            <Button title="Undo changes" disabled={busy !== null} onPress={() => setEdits({})} />
          </>
        ) : undefined
      }>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
        {episode.title || 'Untitled'}
      </Text>
      <Card>
        {track ? (
          <Player track={track} />
        ) : episode.status === 'failed' ? (
          <>
            <Note error>{episode.error}</Note>
            <Row>
              <Button
                kind="primary"
                title="Try again"
                onPress={() =>
                  attempt(null, async () => {
                    await api.retry(id);
                    reload();
                  })
                }
              />
            </Row>
          </>
        ) : (
          <>
            <Note>{describe(episode)}</Note>
            <Progress value={episode.progress} />
            {loadError && (
              <>
                <Note error>{loadError}</Note>
                <Row>
                  <Button title="Try again" onPress={reload} />
                </Row>
              </>
            )}
          </>
        )}
      </Card>
      <View style={styles.actions}>
        <Button
          icon={starred ? 'starred' : 'star'}
          title="Favourite"
          label={starred ? 'Remove from favourites' : 'Add to favourites'}
          onPress={() => toggleFavourite(id)}
        />
        {isDone && canKeepFiles() && (
          <Button
            icon={downloaded ? 'check' : 'download'}
            title={downloaded ? 'Downloaded' : 'Download'}
            label={downloaded ? 'Downloaded. Remove from this device' : 'Download to this device'}
            busy={saving === 'busy'}
            onPress={() =>
              downloaded
                ? confirmDelete('Remove the download from this device?', () => {
                    if (player.track?.id === id) player.close();
                    removeDownload(id);
                  })
                : download(api, episode)
            }
          />
        )}
        <View style={styles.space} />
        <IconButton icon="more" label="More options" onPress={() => setMenu(true)} />
      </View>
      {saving && saving !== 'busy' && <Note error>{saving}</Note>}
      {gone && <Note>This episode is no longer on the server. You still have the download.</Note>}
      {waiting && <Note>Your changes to this episode are waiting to be sent. You can see them in Drafts.</Note>}
      {error && <Note error>{error}</Note>}

      {making ? (
        <Text selectable style={[text, { color: theme.text }]}>
          {episode.script}
        </Text>
      ) : (
        <>
          <Segments<Part>
            value={part}
            onChange={setPart}
            items={[
              { value: 'listen', label: 'Text' },
              { value: 'bookmarks', label: marks ? `Bookmarks (${marks})` : 'Bookmarks' },
              ...(canEdit ? [{ value: 'edit' as const, label: 'Edit' }] : []),
            ]}
          />
          {part === 'listen' &&
            (track && data.sentences.length > 0 ? (
              <Transcript track={track} />
            ) : (
              <Text selectable style={[text, { color: theme.text }]}>
                {episode.script}
              </Text>
            ))}
          {part === 'bookmarks' && (track ? <Bookmarks track={track} /> : <Note>You can add bookmarks once there is audio.</Note>)}
          {part === 'edit' && canEdit && (
            <>
              <ScriptEditor
                api={api}
                script={next.script}
                original={episode.script}
                speed={next.speed}
                sound={next.sound}
                hint="Heard a mistake? Tap the word to fix how it is read, then update the audio."
                onChange={(script) => edit({ script })}
              />
              <SoundSettings api={api} sound={next.sound} speed={next.speed} onChange={edit} />
              <Versions api={api} episode={episode} onRestore={(script) => edit({ script })} />
            </>
          )}
        </>
      )}

      {menu && (
        <Sheet title="Episode" onClose={() => setMenu(false)}>
          {isDone && (
            <Action
              icon="share"
              title={Platform.OS === 'web' ? 'Save MP3' : 'Share MP3'}
              detail={downloaded && size(downloaded.bytes)}
              busy={busy === 'share'}
              onPress={() => attempt('share', () => shareAudio(api.audioUrl(episode), episode.title, local))}
            />
          )}
          <Action icon="text" title="Export the script" detail="Text file" onPress={() => attempt(null, () => shareText(episode.title, 'txt', episode.script))} />
          {data.sentences.length > 0 && (
            <Action icon="list" title="Export subtitles" detail="SRT file, for a video" onPress={() => attempt(null, () => shareText(episode.title, 'srt', toSrt(data)))} />
          )}
          {!gone && (
            <Action
              icon="pen"
              title="Rename"
              disabled={!isOnline}
              onPress={() => {
                setMenu(false);
                setRenaming(true);
              }}
            />
          )}
          {canEdit && <Action icon="copy" title="Duplicate" busy={busy === 'duplicate'} disabled={!isOnline} onPress={duplicate} />}
          <Action icon="trash" danger title="Delete" disabled={!isOnline && !gone} onPress={remove} />
          {error && <Note error>{error}</Note>}
        </Sheet>
      )}
      {renaming && (
        <RenameSheet
          title={episode.title}
          onSave={async (title) => {
            await api.rename(id, title);
            library.set((old) => old && old.map((e) => (e.id === id ? { ...e, title } : e)));
            await reload();
            setRenaming(false);
          }}
          onCancel={() => setRenaming(false)}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 24, lineHeight: 36, fontWeight: '700', textAlign: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  space: { flex: 1 },
});
