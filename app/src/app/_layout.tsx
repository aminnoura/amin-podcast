import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { AppStateProvider } from '@/lib/app-state';
import { PlayerProvider } from '@/lib/player';
import { useIsDark, useTheme } from '@/lib/theme';

/** Under a screen that was opened by a link or a reload, so there is always a way back. */
export const unstable_settings = { anchor: '(tabs)' };

export default function Layout() {
  return (
    <AppStateProvider>
      <PlayerProvider>
        <Screens />
      </PlayerProvider>
    </AppStateProvider>
  );
}

function Screens() {
  const theme = useTheme();
  const isDark = useIsDark();
  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: theme.background },
          headerTintColor: theme.accent,
          headerTitleStyle: { color: theme.text },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: theme.background },
        }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Amin Podcast' }} />
        <Stack.Screen name="new" options={{ title: 'New episode' }} />
        <Stack.Screen name="review" options={{ title: 'Review' }} />
        <Stack.Screen name="episode/[id]" options={{ title: 'Episode' }} />
      </Stack>
    </>
  );
}
