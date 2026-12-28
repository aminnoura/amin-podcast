import { Directory, File, Paths } from 'expo-file-system';

/** Scripts and audio kept on this device. */
export const canKeepFiles = () => true;

function folder() {
  const found = new Directory(Paths.document, 'offline');
  if (!found.exists) found.create({ intermediates: true, idempotent: true });
  return found;
}

export async function saveText(name: string, text: string) {
  await new File(folder(), name).write(text);
}

export async function readText(name: string): Promise<string | null> {
  const file = new File(folder(), name);
  return file.exists ? file.text() : null;
}

/** Returns its size. A download that stops halfway leaves nothing under this name. */
export async function saveAudio(name: string, url: string): Promise<number> {
  const partial = await File.downloadFileAsync(url, new File(folder(), `${name}.part`), { idempotent: true });
  const file = new File(folder(), name);
  if (file.exists) file.delete();
  await partial.move(file);
  return new File(folder(), name).size;
}

/** An address the player can open, or null. The app folder can move, so it is never stored. */
export async function audioAddress(name: string): Promise<string | null> {
  const file = new File(folder(), name);
  return file.exists ? file.uri : null;
}

export async function removeFile(name: string) {
  const file = new File(folder(), name);
  if (file.exists) file.delete();
}
