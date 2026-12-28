import { useColorScheme } from 'react-native';

import { settings } from './device';

const light = {
  background: '#F6F4EF', card: '#FFFFFF', text: '#1B2629', muted: '#5A6769', border: '#E2DDD2',
  accent: '#0F6B66', onAccent: '#FFFFFF', soft: '#E1EEEC', highlight: '#FBE3B5', danger: '#A93226', dangerSoft: '#F8E7E4',
  warning: '#7A5300', warningSoft: '#FBEFD3',
};
const dark: typeof light = {
  background: '#101618', card: '#1A2326', text: '#EDF1F0', muted: '#A3B0B1', border: '#2D3A3D',
  accent: '#5CC4BB', onAccent: '#0B1C1B', soft: '#1D3837', highlight: '#5B4715', danger: '#F1948A', dangerSoft: '#3A2422',
  warning: '#F2CE86', warningSoft: '#352B14',
};

export type Theme = typeof light;
export function useIsDark() {
  const system = useColorScheme();
  const { theme } = settings.use();
  return theme === 'system' ? system === 'dark' : theme === 'dark';
}
export const useTheme = (): Theme => (useIsDark() ? dark : light);

/** Script text in the size chosen in Settings. Persian marks need tall lines. */
export function useScriptText(size = 19) {
  const { textScale } = settings.use();
  const fontSize = Math.round(size * textScale);
  return { fontSize, lineHeight: Math.round(fontSize * 2.05), writingDirection: 'rtl', textAlign: 'right' } as const;
}
