function save(address: string, name?: string) {
  const link = document.createElement('a');
  link.href = address;
  if (name) link.download = name;
  link.click();
}

/** `kept`: the downloaded file, which works without a connection. */
export async function shareAudio(url: string, title: string, kept: string | null) {
  if (kept) save(kept, `${title || 'podcast'}.mp3`);
  else save(`${url}&download=true`);
}

export async function shareText(title: string, extension: 'txt' | 'srt', text: string) {
  const address = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  save(address, `${title || 'podcast'}.${extension}`);
  setTimeout(() => URL.revokeObjectURL(address), 10_000);
}
