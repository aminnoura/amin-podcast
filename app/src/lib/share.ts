import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export async function shareAudio(url: string, title: string) {
  const name = title.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 40) || 'podcast';
  const file = await File.downloadFileAsync(url, new File(Paths.cache, `${name}.mp3`), { idempotent: true });
  await Sharing.shareAsync(file.uri, { mimeType: 'audio/mpeg', UTI: 'public.mp3' });
}
