import { useState } from 'react';

import { Button, Field, Note, Row, Sheet } from '@/components/ui';
import type { Sound, Voice } from '@/lib/api';
import { SPEEDS, nameProblem, settingsOf, withHost, withoutHost } from '@/lib/sound';

type Props = {
  /** Null to add a new host. */
  host: Voice | null;
  hosts: Voice[];
  voices: Voice[];
  sound: Sound;
  onSave: (sound: Sound) => void;
  onCancel: () => void;
};

export function HostEditor({ host, hosts, voices, sound, onSave, onCancel }: Props) {
  const [settings, setSettings] = useState(() =>
    host ? settingsOf(host, sound) : { name: '', voice: voices[0].id, speed: 1 },
  );
  const problem = host ? null : nameProblem(settings.name, hosts);
  const isOwn = host !== null && !voices.some((voice) => voice.id === host.id);

  return (
    <Sheet onClose={onCancel}>
      {host ? (
        <Note>{host.label}</Note>
      ) : (
        <>
          <Field
            label="Host name"
            persian
            maxLength={40}
            value={settings.name}
            onChangeText={(name) => setSettings({ ...settings, name })}
          />
          <Note error={Boolean(problem && settings.name)}>
            {problem && settings.name ? problem : 'Start a line with this name and a colon to give it to this host.'}
          </Note>
        </>
      )}
      <Note>Voice</Note>
      <Row>
        {voices.map((voice) => (
          <Button
            key={voice.id}
            title={voice.label}
            label={`Voice ${voice.label}`}
            selected={settings.voice === voice.id}
            onPress={() => setSettings({ ...settings, voice: voice.id })}
          />
        ))}
      </Row>
      <Note>Speed of this host</Note>
      <Row>
        {SPEEDS.map((speed) => (
          <Button
            key={speed}
            title={`${speed}×`}
            label={`Host speed ${speed}`}
            selected={settings.speed === speed}
            onPress={() => setSettings({ ...settings, speed })}
          />
        ))}
      </Row>
      <Row>
        <Button
          kind="primary"
          title="Save host"
          disabled={problem !== null}
          onPress={() => onSave(withHost(voices, sound, { ...settings, name: settings.name.trim() }))}
        />
        {isOwn && <Button kind="danger" title="Remove host" onPress={() => onSave(withoutHost(sound, host.label))} />}
        <Button title="Cancel" onPress={onCancel} />
      </Row>
      {isOwn && <Note>If you remove a host, its name is read aloud as part of the text.</Note>}
    </Sheet>
  );
}
