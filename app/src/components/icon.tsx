import Svg, { Path } from 'react-native-svg';

/** Drawn on a 24 × 24 grid. `solid` ones are filled, the rest are lines. */
const ICONS = {
  play: { solid: 'M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8a.8.8 0 0 0-1.2.7z' },
  pause: { solid: 'M7 5h3.2v14H7zM13.8 5H17v14h-3.2z' },
  stop: { solid: 'M7 7h10v10H7z' },
  starred: { solid: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.5 9.7l5.9-.8z' },
  star: { line: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z' },
  back: { line: 'M4 4.5v5h5M4.6 9.5A8.2 8.2 0 1 1 4 14' },
  forward: { line: 'M20 4.5v5h-5M19.4 9.5A8.2 8.2 0 1 0 20 14' },
  download: { line: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14' },
  check: { line: 'M5 12.5l4.5 4.5L19 7.5' },
  more: { solid: 'M5 10.3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4zM12 10.3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4zM19 10.3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4z' },
  close: { line: 'M6 6l12 12M18 6L6 18' },
  plus: { line: 'M12 5v14M5 12h14' },
  search: { line: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4.5 4.5' },
  sort: { line: 'M7 5v14M3.5 15.5L7 19l3.5-3.5M13 6h7.5M13 11h5.5M13 16h3.5' },
  bookmark: { line: 'M7 4h10v16l-5-3.8L7 20z' },
  moon: { line: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z' },
  repeat: { line: 'M17 3l3.5 3.5L17 10M20 6.5H7a3.5 3.5 0 0 0-3.5 3.5v1M7 21l-3.5-3.5L7 14M4 17.5h13a3.5 3.5 0 0 0 3.5-3.5v-1' },
  list: { line: 'M8.5 6H20M8.5 12H20M8.5 18H20M4 6h.01M4 12h.01M4 18h.01' },
  mic: { line: 'M12 3.5a3 3 0 0 0-3 3V11a3 3 0 0 0 6 0V6.5a3 3 0 0 0-3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21' },
  pen: { line: 'M4 20l1-4.5L16 4.5a1.8 1.8 0 0 1 2.5 0l1 1a1.8 1.8 0 0 1 0 2.5L8.5 19z' },
  settings: { line: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM9 14.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z' },
  undo: { line: 'M8 5L4 9l4 4M4.5 9H14a5.5 5.5 0 0 1 0 11h-4' },
  redo: { line: 'M16 5l4 4-4 4M19.5 9H10a5.5 5.5 0 0 0 0 11h4' },
  trash: { line: 'M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5' },
  share: { line: 'M12 15V4M8 7.5L12 3.5l4 4M6 11.5H5V20h14v-8.5h-1' },
  copy: { line: 'M9 9h11v11H9zM5.5 15H4V4h11v1.5' },
  text: { line: 'M4 6h16M4 11h16M4 16h10' },
  offline: { line: 'M4 4l16 16M9 6.3A7 7 0 0 1 18.5 10a4.5 4.5 0 0 1 1.7 7.5M16 18.5H7.5A5 5 0 0 1 6 8.8' },
  alert: { line: 'M12 4L2.8 19.5h18.4zM12 10v4.5M12 17.2v.01' },
  clock: { line: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 8v4.5l3 2' },
  chevron: { line: 'M6 9.5l6 6 6-6' },
  sound: { line: 'M4 10v4h3.5L12 18V6L7.5 10zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11' },
} as const satisfies Record<string, { solid: string } | { line: string }>;

export type IconName = keyof typeof ICONS;

/** Decoration only: the button or text beside it has the name. */
export function Icon({ name, color, size = 22 }: { name: IconName; color: string; size?: number }) {
  const icon: { solid?: string; line?: string } = ICONS[name];
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      {icon.solid ? (
        <Path d={icon.solid} fill={color} />
      ) : (
        <Path d={icon.line} stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
      )}
    </Svg>
  );
}
