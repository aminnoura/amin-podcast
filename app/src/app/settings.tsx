import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button, Card, Field, Note, Screen } from '@/components/ui';
import { createApi, type Dictionary } from '@/lib/api';
import { useAppState } from '@/lib/app-state';
import { messageOf } from '@/lib/format';
import { useTheme } from '@/lib/theme';

export default function Settings() {
  const { api, connection, setConnection } = useAppState();
  const theme = useTheme();
  const [url, setUrl] = useState(connection.url);
  const [code, setCode] = useState(connection.code);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [words, setWords] = useState<Dictionary>({});

  useEffect(() => {
    if (connection.url && connection.code) api.dictionary().then(setWords).catch(() => {});
  }, [api, connection]);

  const save = async () => {
    setBusy(true);
    setError(null);
    const next = { url: url.trim().replace(/\/+$/, ''), code: code.trim() };
    try {
      await createApi(next).voices();
      setConnection(next);
      router.dismissTo('/');
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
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
      {error && <Note error>{error}</Note>}
      <Button kind="primary" title="Connect" busy={busy} disabled={!url.trim() || !code.trim()} onPress={save} />
      <Text accessibilityRole="header" style={[styles.heading, { color: theme.text }]}>
        My dictionary
      </Text>
      {Object.keys(words).length === 0 && <Note>Words you choose to remember while reviewing a script appear here.</Note>}
      {Object.entries(words).map(([word, marked]) => (
        <Card key={word}>
          <View style={styles.word}>
            <Button
              kind="danger"
              title="Remove"
              label={`Remove ${word}`}
              onPress={() => api.deleteWord(word).then(setWords).catch((e) => setError(messageOf(e)))}
            />
            <Text style={[styles.marked, { color: theme.text }]}>{marked}</Text>
          </View>
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 20, fontWeight: '600', marginTop: 12 },
  word: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  marked: { fontSize: 22, lineHeight: 42, writingDirection: 'rtl' },
});
