import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

const KINDS = {
  script: {
    types: ['text/plain', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    megabytes: 5,
  },
  music: { types: ['audio/*'], megabytes: 30 },
};

/** Returns null when the user closes the picker. */
export async function pickFile(kind: keyof typeof KINDS): Promise<{ name: string; data: ArrayBuffer } | null> {
  const { types, megabytes } = KINDS[kind];
  const result = await DocumentPicker.getDocumentAsync({ type: types, base64: false });
  if (result.canceled) return null;
  const [asset] = result.assets;
  if ((asset.size ?? 0) > megabytes * 1_000_000) throw new Error(`That file is too large. The limit is ${megabytes} MB.`);
  const file = Platform.OS === 'web' ? asset.file : new File(asset.uri);
  if (!file) throw new Error('That file could not be read.');
  return { name: asset.name.replace(/\.[^.]+$/, '').slice(0, 200) || 'File', data: await file.arrayBuffer() };
}
