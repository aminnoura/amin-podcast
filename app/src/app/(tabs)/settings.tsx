import { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';

import { Button, Card, Chip, Field, Heading, IconButton, Note, Row, Screen } from '@/components/ui';
import { createApi, type Dictionary } from '@/lib/api';
import { useAppState } from '@/lib/app-state';
import { confirm } from '@/lib/confirm';
import { change, dayOf, downloads, library, listening, settings, type Settings as Values } from '@/lib/device';
import { canKeepFiles } from '@/lib/files';
import { hoursAndMinutes, messageOf, size } from '@/lib/format';
import { refreshLibrary, removeDownload } from '@/lib/library';
import { createStore } from '@/lib/store';
import { useScriptText, useTheme } from '@/lib/theme';

const THEMES: { theme: Values['theme']; label: string }[] = [
  { theme: 'system', label: 'Automatic' },
  { theme: 'light', label: 'Light' },
  { theme: 'dark', label: 'Dark' },
];
const SIZES = [
  { scale: 0.85, label: 'Small' },
  { scale: 1, label: 'Normal' },
  { scale: 1.25, label: 'Large' },
  { scale: 1.5, label: 'Very large' },
];
const SKIPS = [5, 10, 15, 30];
/** The last dictionary seen, so it can be read offline. */
const dictionary = createStore<Dictionary>({}, 'dictionary');

export default function Settings() {
  return (
    <Screen title="Settings">
      <Listening />
      <Appearance />
      <Storage />
      <Server />
      <Words />
    </Screen>
  );
}

/** Seconds on each of the last seven days, oldest first, and the days in a row up to now. */
function summary(days: Record<string, number>) {
  const back = (n: number) => {
    const date = new Date();
    date.setDate(date.getDate() - n);
    return { date, seconds: days[dayOf(date)] ?? 0 };
  };
  const week = [6, 5, 4, 3, 2, 1, 0].map(back);
  let streak = 0;
  // Today still counts as open: yesterday's row isn't lost yet.
  for (let n = back(0).seconds ? 0 : 1; back(n).seconds > 0; n += 1) streak += 1;
  return { week, streak, total: Object.values(days).reduce((sum, s) => sum + s, 0) };
}

function Listening() {
  const theme = useTheme();
  const { skip } = settings.use();
  const { week, streak, total } = summary(listening.use());
  const most = Math.max(60, ...week.map((day) => day.seconds));
  const inWeek = week.reduce((sum, day) => sum + day.seconds, 0);
  const facts = [
    { label: 'Last 7 days', value: hoursAndMinutes(inWeek) },
    { label: 'In total', value: hoursAndMinutes(total) },
    { label: 'Days in a row', value: String(streak) },
  ];
  return (
    <>
      <Heading>Listening</Heading>
      <Card>
        <View style={styles.facts}>
          {facts.map(({ label, value }) => (
            <View key={label} accessible accessibilityLabel={`${label}: ${value}`} style={styles.fact}>
              <Text style={[styles.value, { color: theme.text }]}>{value}</Text>
              <Text style={[styles.small, { color: theme.muted }]}>{label}</Text>
            </View>
          ))}
        </View>
        <View style={styles.week}>
          {week.map(({ date, seconds }) => {
            const day = date.toLocaleDateString(undefined, { weekday: 'short' });
            return (
              <View key={dayOf(date)} accessible accessibilityLabel={`${day}: ${hoursAndMinutes(seconds)}`} style={styles.day}>
                <View style={styles.space}>
                  <View style={{ height: Math.max(3, (seconds / most) * 64), backgroundColor: seconds ? theme.accent : theme.border, borderRadius: 4 }} />
                </View>
                <Text style={[styles.small, { color: theme.muted }]}>{day}</Text>
              </View>
            );
          })}
        </View>
        <Note>Seconds to jump back and forward</Note>
        <Row>
          {SKIPS.map((value) => (
            <Chip key={value} title={`${value} s`} label={`Jump ${value} seconds`} selected={skip === value} onPress={() => change({ skip: value })} />
          ))}
        </Row>
      </Card>
    </>
  );
}

function Appearance() {
  const theme = useTheme();
  const { theme: chosen, textScale } = settings.use();
  const text = useScriptText();
  return (
    <>
      <Heading>Appearance</Heading>
      <Card>
        <Row>
          {THEMES.map(({ theme: value, label }) => (
            <Chip key={value} title={label} label={`Colours: ${label}`} selected={chosen === value} onPress={() => change({ theme: value })} />
          ))}
        </Row>
        <Note>Size of script text</Note>
        <Row>
          {SIZES.map(({ scale, label }) => (
            <Chip key={scale} title={label} label={`Text size: ${label}`} selected={textScale === scale} onPress={() => change({ textScale: scale })} />
          ))}
        </Row>
        <Text style={[text, { color: theme.text }]}>این کتابِ جدیدِ دوستِ من است.</Text>
      </Card>
    </>
  );
}

function Storage() {
  const theme = useTheme();
  const { api, connected } = useAppState();
  const { downloadSince } = settings.use();
  const kept = downloads.use();
  const ids = Object.keys(kept);
  const bytes = Object.values(kept).reduce((sum, d) => sum + d.bytes, 0);
  const title = (id: string) => library.get()?.find((e) => e.id === id)?.title || 'Untitled';
  if (!canKeepFiles()) {
    return (
      <>
        <Heading>Downloads</Heading>
        <Note>This browser can keep episodes only when the app is opened from an https address.</Note>
      </>
    );
  }
  return (
    <>
      <Heading>Downloads</Heading>
      <Card>
        <View style={styles.switch}>
          <Text style={[styles.switchText, { color: theme.text }]}>Download new episodes automatically</Text>
          <Switch
            accessibilityLabel="Download new episodes automatically"
            value={downloadSince !== null}
            onValueChange={(on) => {
              change({ downloadSince: on ? Date.now() / 1000 : null });
              if (on && connected) refreshLibrary(api).catch(() => {});
            }}
          />
        </View>
        <Note>{ids.length ? `${ids.length} downloaded, ${size(bytes)}` : 'No episodes are downloaded.'}</Note>
        {ids.map((id) => (
          <View key={id} style={styles.word}>
            <Text numberOfLines={1} style={[styles.kept, { color: theme.text }]}>
              {title(id)}
            </Text>
            <Text style={{ color: theme.muted }}>{size(kept[id].bytes)}</Text>
            <IconButton icon="trash" label={`Remove the download of ${title(id)}`} onPress={() => removeDownload(id)} />
          </View>
        ))}
        {ids.length > 1 && (
          <Row>
            <Button
              kind="danger"
              title="Remove all downloads"
              onPress={() => confirm('Remove all downloads from this device?', 'Remove', () => ids.forEach((id) => removeDownload(id)))}
            />
          </Row>
        )}
      </Card>
    </>
  );
}

function Server() {
  const { connection, connected, setConnection } = useAppState();
  const [url, setUrl] = useState(connection.url);
  const [code, setCode] = useState(connection.code);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const save = async () => {
    setBusy(true);
    setMessage(null);
    const next = { url: url.trim().replace(/\/+$/, ''), code: code.trim() };
    try {
      await createApi(next).voices();
      setConnection(next);
      setMessage({ text: 'Connected.', error: false });
    } catch (e) {
      setMessage({ text: messageOf(e), error: true });
    }
    setBusy(false);
  };
  return (
    <>
      <Heading>Server</Heading>
      <Card>
        <Field
          label="Server address"
          value={url}
          onChangeText={setUrl}
          placeholder="https://your-app.go.altare.global"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />
        <Field label="Access code" value={code} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} secureTextEntry />
        {message && <Note error={message.error}>{message.text}</Note>}
        <Row>
          <Button kind={connected ? 'secondary' : 'primary'} title="Connect" busy={busy} disabled={!url.trim() || !code.trim()} onPress={save} />
        </Row>
      </Card>
    </>
  );
}

function Words() {
  const theme = useTheme();
  const { api, connected } = useAppState();
  const words = dictionary.use();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (connected) api.dictionary().then(dictionary.set).catch(() => {});
  }, [api, connected]);
  return (
    <>
      <Heading>My dictionary</Heading>
      {Object.keys(words).length === 0 && <Note>Words you choose to remember while reviewing a script appear here.</Note>}
      {error && <Note error>{error}</Note>}
      {Object.entries(words).map(([word, marked]) => (
        <Card key={word}>
          <View style={styles.word}>
            <Button
              kind="danger"
              title="Remove"
              label={`Remove ${word}`}
              onPress={() => {
                setError(null);
                api.deleteWord(word).then(dictionary.set).catch((e) => setError(messageOf(e)));
              }}
            />
            <Text style={[styles.marked, { color: theme.text }]}>{marked}</Text>
          </View>
        </Card>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  facts: { flexDirection: 'row', gap: 8 },
  fact: { flex: 1, gap: 2 },
  value: { fontSize: 21, fontWeight: '700' },
  small: { fontSize: 13 },
  week: { flexDirection: 'row', gap: 8 },
  day: { flex: 1, gap: 4, alignItems: 'center' },
  space: { height: 64, alignSelf: 'stretch', justifyContent: 'flex-end' },
  switch: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  switchText: { flex: 1, fontSize: 16 },
  word: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  kept: { flex: 1, fontSize: 16, textAlign: 'left' },
  marked: { fontSize: 22, lineHeight: 42, writingDirection: 'rtl' },
});
