import type { Host, Sound, Voice } from './api';

export const SPEEDS = [0.8, 0.9, 1, 1.1, 1.25];
export const MAX_HOSTS = 10;
export const DEFAULT_SOUND: Sound = {
  style: 'calm',
  hosts: [],
  intro: null,
  outro: null,
  background: null,
  background_volume: 'soft',
};

const LETTERS: Record<string, string> = { ي: 'ی', ى: 'ی', ك: 'ک', ة: 'ه', ۀ: 'ه', ـ: '' };

/** For comparing names, as on the server: without marks, extra spaces, case or Arabic letter forms. */
export const plainText = (name: string) =>
  name
    .replace(/[يىكةۀـ]/g, (letter) => LETTERS[letter])
    .replace(/[\u064b-\u0652\u0654\u0670\u200e\u200f\ufeff]/g, '')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .join(' ');

const isFor = (voice: Voice) => (host: Host) => voice.aliases.includes(plainText(host.name));

/** Everyone the script can name: the built-in hosts, then the user's own. */
export function hostsOf(voices: Voice[], sound: Sound): Voice[] {
  const own = sound.hosts.filter((host) => !voices.some((voice) => isFor(voice)(host)));
  return [
    ...voices,
    ...own.map((host) => ({ id: `own ${host.name}`, label: host.name, scriptName: host.name, aliases: [plainText(host.name)] })),
  ];
}

/** The settings of a host, whether or not they were changed. */
export function settingsOf(host: Voice, sound: Sound): Host {
  return sound.hosts.find(isFor(host)) ?? { name: host.scriptName, voice: host.id, speed: 1 };
}

/** Saves a host's settings. A built-in host with nothing changed isn't stored. */
export function withHost(voices: Voice[], sound: Sound, next: Host): Sound {
  const key = plainText(next.name);
  const builtIn = voices.find((voice) => voice.aliases.includes(key));
  const same = (host: Host) => (builtIn ? isFor(builtIn)(host) : plainText(host.name) === key);
  const unchanged = builtIn && next.voice === builtIn.id && next.speed === 1;
  const at = sound.hosts.findIndex(same);
  const others = sound.hosts.filter((host) => !same(host));
  if (unchanged) return { ...sound, hosts: others };
  return { ...sound, hosts: at < 0 ? [...others, next] : sound.hosts.map((host, i) => (i === at ? next : host)) };
}

export const withoutHost = (sound: Sound, name: string): Sound => ({
  ...sound,
  hosts: sound.hosts.filter((host) => plainText(host.name) !== plainText(name)),
});

/** What is wrong with a new host name, or null. */
export function nameProblem(name: string, hosts: Voice[]): string | null {
  const key = plainText(name);
  if (!key) return 'Write a name.';
  if (/[:：[\]\d۰-۹٠-٩]/.test(name)) return "A name can't have digits, colons or brackets.";
  if (hosts.some((host) => host.aliases.includes(key))) return 'There is already a host with this name.';
  return null;
}

export const sameSound = (a: Sound, b: Sound) =>
  (Object.keys(DEFAULT_SOUND) as (keyof Sound)[]).every((key) => JSON.stringify(a[key]) === JSON.stringify(b[key]));
