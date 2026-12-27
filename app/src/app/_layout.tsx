import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { AppStateProvider } from '@/lib/app-state';
import { useTheme } from '@/lib/theme';

export default function Layout() {
  const theme = useTheme();
  return (
    <AppStateProvider>
      <StatusBar style="auto" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: theme.background },
          headerTintColor: theme.accent,
          headerTitleStyle: { color: theme.text },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: theme.background },
        }}>
        <Stack.Screen name="index" options={{ title: 'Episodes' }} />
        <Stack.Screen name="new" options={{ title: 'New episode' }} />
        <Stack.Screen name="review" options={{ title: 'Review' }} />
        <Stack.Screen name="episode/[id]" options={{ title: 'Episode' }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
      </Stack>
    </AppStateProvider>
  );
}
