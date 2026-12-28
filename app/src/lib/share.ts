import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

const nameFor = (title: string) => title.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 40) || 'podcast';

/** `kept`: the downloaded file, which works without a connection. */
export async function shareAudio(url: string, title: string, kept: string | null) {
  const target = new File(Paths.cache, `${nameFor(title)}.mp3`);
  if (kept) {
    if (target.exists) target.delete();
    await new File(kept).copy(target);
  } else {
    await File.downloadFileAsync(url, target, { idempotent: true });
  }
  await Sharing.shareAsync(target.uri, { mimeType: 'audio/mpeg', UTI: 'public.mp3' });
}

export async function shareText(title: string, extension: 'txt' | 'srt', text: string) {
  const file = new File(Paths.cache, `${nameFor(title)}.${extension}`);
  await file.write(text);
  await Sharing.shareAsync(file.uri, { mimeType: 'text/plain', UTI: 'public.plain-text' });
}
