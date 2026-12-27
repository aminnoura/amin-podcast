import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

const TYPES = ['text/plain', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
const MAX_BYTES = 5_000_000;

/** Returns null when the user closes the picker. */
export async function pickScript(): Promise<{ name: string; data: ArrayBuffer } | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: TYPES, base64: false });
  if (result.canceled) return null;
  const [asset] = result.assets;
  if ((asset.size ?? 0) > MAX_BYTES) throw new Error('That file is too large. The limit is 5 MB.');
  const file = Platform.OS === 'web' ? asset.file : new File(asset.uri);
  if (!file) throw new Error('That file could not be read.');
  return { name: asset.name.replace(/\.[^.]+$/, ''), data: await file.arrayBuffer() };
}
