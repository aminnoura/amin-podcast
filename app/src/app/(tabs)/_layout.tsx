import { Tabs } from 'expo-router';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { drafts, isBlank, outbox } from '@/lib/device';
import { useTheme } from '@/lib/theme';

export default function TabLayout() {
  const theme = useTheme();
  const wide = useWindowDimensions().width >= 900;
  const { bottom } = useSafeAreaInsets();
  const waiting = drafts.use().filter((d) => !isBlank(d)).length + outbox.use().length;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarPosition: wide ? 'left' : 'bottom',
        tabBarActiveTintColor: theme.accent,
        tabBarInactiveTintColor: theme.muted,
        tabBarStyle: { backgroundColor: theme.card, borderColor: theme.border, ...(wide ? { minWidth: 220, maxWidth: 220 } : { height: 60 + bottom, paddingTop: 4 }) },
        ...(wide && { tabBarActiveBackgroundColor: theme.soft }),
        tabBarLabelStyle: { fontSize: wide ? 15 : 12, fontWeight: '600' },
        tabBarBadgeStyle: { backgroundColor: theme.accent, color: theme.onAccent },
        sceneStyle: { backgroundColor: theme.background },
      }}>
      <Tabs.Screen name="index" options={{ title: 'Episodes', tabBarIcon: ({ color }) => <Icon name="mic" color={String(color)} /> }} />
      <Tabs.Screen
        name="drafts"
        options={{ title: 'Drafts', tabBarBadge: waiting || undefined, tabBarIcon: ({ color }) => <Icon name="pen" color={String(color)} /> }}
      />
      <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarIcon: ({ color }) => <Icon name="settings" color={String(color)} /> }} />
    </Tabs>
  );
}
