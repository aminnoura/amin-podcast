export async function shareAudio(url: string) {
  const link = document.createElement('a');
  link.href = `${url}?download=true`;
  link.click();
}
