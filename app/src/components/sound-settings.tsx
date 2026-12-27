import { useState } from 'react';

import { HostEditor } from '@/components/host-editor';
import { MusicPicker } from '@/components/music-picker';
import { Button, Card, Note, Row } from '@/components/ui';
import type { Api, Sound, Track, Voice, Volume } from '@/lib/api';
import { useAppState } from '@/lib/app-state';
import { messageOf } from '@/lib/format';
import { MAX_HOSTS, SPEEDS, hostsOf, settingsOf } from '@/lib/sound';

type Slot = 'intro' | 'outro' | 'background';
type Props = {
  api: Api;
  sound: Sound;
  speed: number;
  onChange: (change: { sound?: Sound; speed?: number }) => void;
};

const SLOTS: { slot: Slot; label: string }[] = [
  { slot: 'intro', label: 'Intro' },
  { slot: 'outro', label: 'Outro' },
  { slot: 'background', label: 'Background' },
];
const VOLUMES: { volume: Volume; label: string }[] = [
  { volume: 'soft', label: 'Soft' },
  { volume: 'medium', label: 'Medium' },
  { volume: 'strong', label: 'Strong' },
];

export function SoundSettings({ api, sound, speed, onChange }: Props) {
  const { voices } = useAppState();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Voice | 'new' | null>(null);
  const [choosing, setChoosing] = useState<Slot | null>(null);
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hosts = hostsOf(voices, sound);
  const setSound = (change: Partial<Sound>) => onChange({ sound: { ...sound, ...change } });

  const toggle = async () => {
    setOpen(!open);
    setError(null);
    if (open) return;
    try {
      setTracks(await api.music());
    } catch (e) {
      setError(messageOf(e));
    }
  };
  const nameOf = (id: string | null) =>
    id === null ? 'None' : tracks === null ? '…' : (tracks.find((track) => track.id === id)?.name ?? 'Removed');
  const describeHost = (host: Voice) => {
    const { voice, speed: own } = settingsOf(host, sound);
    const reads = voice === host.id ? '' : ` · ${voices.find((v) => v.id === voice)?.label ?? voice}`;
    // Keeps a Persian name from reordering the rest.
    return `\u200e\u2068${host.label}\u2069${reads}${own === 1 ? '' : ` · ${own}×`}`;
  };

  return (
    <>
      <Row>
        <Button title="Sound, hosts and music" selected={open} onPress={toggle} />
      </Row>
      {open && (
        <Card>
          <Note>Speed</Note>
          <Row>
            {SPEEDS.map((value) => (
              <Button
                key={value}
                title={`${value}×`}
                label={`Speed ${value}`}
                selected={speed === value}
                onPress={() => onChange({ speed: value })}
              />
            ))}
          </Row>
          <Note>Speaking style</Note>
          <Row>
            <Button title="Calm" selected={sound.style === 'calm'} onPress={() => setSound({ style: 'calm' })} />
            <Button title="Lively" selected={sound.style === 'lively'} onPress={() => setSound({ style: 'lively' })} />
          </Row>
          <Note>Hosts. Tap one to change its voice or speed.</Note>
          <Row>
            {hosts.map((host) => (
              <Button key={host.id} title={describeHost(host)} label={`Host ${host.label}`} onPress={() => setEditing(host)} />
            ))}
            <Button title="Add a host" disabled={!voices.length || sound.hosts.length >= MAX_HOSTS} onPress={() => setEditing('new')} />
          </Row>
          <Note>Music. Upload only music you have the right to use.</Note>
          <Row>
            {SLOTS.map(({ slot, label }) => (
              <Button
                key={slot}
                title={`${label}: ${nameOf(sound[slot])}`}
                label={`${label} music`}
                disabled={tracks === null}
                onPress={() => setChoosing(slot)}
              />
            ))}
          </Row>
          {sound.background && (
            <>
              <Note>Background volume</Note>
              <Row>
                {VOLUMES.map(({ volume, label }) => (
                  <Button
                    key={volume}
                    title={label}
                    label={`Background volume ${label}`}
                    selected={sound.background_volume === volume}
                    onPress={() => setSound({ background_volume: volume })}
                  />
                ))}
              </Row>
            </>
          )}
          {error && <Note error>{error}</Note>}
        </Card>
      )}
      {editing && (
        <HostEditor
          host={editing === 'new' ? null : editing}
          hosts={hosts}
          voices={voices}
          sound={sound}
          onSave={(next) => {
            onChange({ sound: next });
            setEditing(null);
          }}
          onCancel={() => setEditing(null)}
        />
      )}
      {choosing && tracks && (
        <MusicPicker
          api={api}
          tracks={tracks}
          selected={sound[choosing]}
          onTracks={setTracks}
          onSelect={(id) => {
            setSound({ [choosing]: id });
            setChoosing(null);
          }}
          onCancel={() => setChoosing(null)}
        />
      )}
    </>
  );
}
