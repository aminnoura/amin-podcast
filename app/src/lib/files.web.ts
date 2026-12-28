/** Browsers offer this only on https and localhost. */
export const canKeepFiles = () => typeof caches !== 'undefined';

const open = () => caches.open('podcast-files');
const key = (name: string) => `/offline-files/${encodeURIComponent(name)}`;
const addresses = new Map<string, string>();

export async function saveText(name: string, text: string) {
  if (canKeepFiles()) await (await open()).put(key(name), new Response(text));
}

export async function readText(name: string): Promise<string | null> {
  if (!canKeepFiles()) return null;
  const found = await (await open()).match(key(name));
  return found ? found.text() : null;
}

export async function saveAudio(name: string, url: string): Promise<number> {
  if (!canKeepFiles()) throw new Error('This browser can keep episodes only from an https address.');
  // Asks the browser not to clear them when space runs low.
  navigator.storage?.persist?.().catch(() => {});
  const response = await fetch(url);
  if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/')) throw new Error('The audio could not be downloaded.');
  const audio = await response.blob();
  await (await open()).put(key(name), new Response(audio));
  return audio.size;
}

export async function audioAddress(name: string): Promise<string | null> {
  const known = addresses.get(name);
  if (known) return known;
  if (!canKeepFiles()) return null;
  const found = await (await open()).match(key(name));
  if (!found) return null;
  const address = URL.createObjectURL(new Blob([await found.arrayBuffer()], { type: 'audio/mpeg' }));
  addresses.set(name, address);
  return address;
}

export async function removeFile(name: string) {
  const address = addresses.get(name);
  if (address) URL.revokeObjectURL(address);
  addresses.delete(name);
  if (canKeepFiles()) await (await open()).delete(key(name));
}
