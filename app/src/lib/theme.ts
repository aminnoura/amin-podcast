import { useColorScheme } from 'react-native';

const light = {
  background: '#F7F5F1', card: '#FFFFFF', text: '#1D2A2E', muted: '#5E6B6E', border: '#DDD8CE',
  accent: '#0F6B66', onAccent: '#FFFFFF', highlight: '#FBE3B5', danger: '#A93226',
};
const dark: typeof light = {
  background: '#12191B', card: '#1C2628', text: '#EDF1F0', muted: '#9FADAE', border: '#334044',
  accent: '#5CC4BB', onAccent: '#0B1C1B', highlight: '#5B4715', danger: '#F1948A',
};

export type Theme = typeof light;
export const useTheme = (): Theme => (useColorScheme() === 'dark' ? dark : light);
