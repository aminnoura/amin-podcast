// Clicks through the whole app in Chrome, against a real server with an empty data folder.
// Usage: node e2e/click-through.mjs <url> <access code> [folder for screenshots]
import { chromium } from 'playwright-core';

const [url, code, shots] = process.argv.slice(2);
if (!url || !code) throw new Error('Usage: node e2e/click-through.mjs <url> <access code> [screenshot folder]');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 430, height: 930 } });
page.setDefaultTimeout(20_000);
const problems = [];
page.on('pageerror', (e) => problems.push(String(e)));
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));

// Tabs in the background are still in the page, but inert.
const active = page.locator('xpath=//*[not(ancestor-or-self::*[@inert])]');
const button = (name) => page.getByRole('button', { name, exact: true }).and(active).last();
const tab = (name) => page.getByRole('tab', { name }).and(active).last();
/** Opens a main tab, and waits until the one before can't be used any more. */
async function go(name) {
  await tab(name).click();
  await page.getByRole('heading', { name, exact: true }).and(active).waitFor();
  const others = page.getByRole('heading', { name: /^(Episodes|Drafts|Settings)$/ }).and(active);
  while ((await others.count()) > 1) await page.waitForTimeout(20);
}
const script = () => page.getByLabel('Script', { exact: true }).and(active).last();
const shot = (name) => shots && page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
const expect = (ok, what) => {
  if (!ok) throw new Error(what);
};
/** The audio is loaded only when it is played, so this waits for the finished episode itself. */
const remade = (revision) =>
  page.waitForResponse(async (r) => {
    if (!/\/api\/episodes\/[0-9a-f]{32}$/.test(r.url()) || r.request().method() !== 'GET') return false;
    const episode = await r.json();
    return episode.revision === revision && episode.status === 'done';
  }, { timeout: 60_000 });
async function step(name, action) {
  try {
    await action();
    console.log('ok  ', name);
  } catch (e) {
    console.log('FAIL', name, String(e).split('\n')[0]);
    if (problems.length) console.log('Browser errors:', problems);
    await shot('fail');
    await browser.close();
    process.exit(1);
  }
}
/** Speaks a line and returns what was sent to the server. */
async function listen(line) {
  const [request] = await Promise.all([
    page.waitForRequest((r) => r.url().endsWith('/api/preview')),
    button(`Listen to line ${line}`).click(),
  ]);
  await page.waitForResponse((r) => r.url().includes('/previews/') && r.status() < 300);
  await button(`Stop line ${line}`).waitFor();
  await button(`Listen to line ${line}`).waitFor(); // it ends by itself
  return request.postDataJSON().script;
}

async function remove() {
  await button('More options').click();
  page.once('dialog', (d) => d.accept());
  await button('Delete').click();
}

/** A short WAV file, to stand in for music. */
function tone(seconds) {
  const rate = 22050;
  const data = Buffer.alloc(44 + seconds * rate * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(data.length - 8, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); // PCM
  data.writeUInt16LE(1, 22); // mono
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(data.length - 44, 40);
  for (let i = 0; i < seconds * rate; i += 1) data.writeInt16LE(Math.round(6000 * Math.sin(i / 8)), 44 + i * 2);
  return data;
}

await page.addInitScript(() => {
  const { play } = HTMLMediaElement.prototype;
  HTMLMediaElement.prototype.play = function (...args) {
    window.lastPlayed = this;
    return play.apply(this, args);
  };
});
await page.goto(url);
await step('connect', async () => {
  await go('Settings');
  await page.getByLabel('Access code').fill(code);
  await button('Connect').click();
  await page.getByText('Connected.').waitFor();
  await go('Episodes');
  await button('New episode').click();
});
await step('import a file', async () => {
  await button('Script options').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button('Import a file').click()]);
  await chooser.setFiles({ name: 'قسمت.txt', mimeType: 'text/plain', buffer: Buffer.from('رضا: سلام\r\nامیر: خوبی') });
  await page.waitForFunction(() => [...document.querySelectorAll('textarea')].some((t) => t.value === 'رضا: سلام\nامیر: خوبی'));
  expect((await page.getByLabel('Title', { exact: true }).inputValue()) === 'قسمت', 'title from the file name');
});
await step('write, with a pause at the cursor', async () => {
  await button('Add Amir line').click();
  expect((await script().inputValue()).endsWith('\nامیر: '), 'host line');
  await script().fill('رضا: این کتاب جدید دوست من است.\nامیر: آن مرد گل قرمز خرید.\nآن مرد رفت.');
  await script().press('ArrowUp');
  await script().press('ArrowUp');
  await script().press('ArrowUp'); // the first line's start
  for (let i = 0; i < 8; i += 1) await script().press('ArrowLeft'); // forward in Persian
  await button('Add pause').click();
  await button('0.3 seconds').click();
  expect((await script().inputValue()).startsWith('رضا: این [مکث ۰٫۳] کتاب'), await script().inputValue());
  await shot('new');
  await button('Add vowel marks').click();
});
await step('listen to a line in Review', async () => {
  await button('Listen to line 2').waitFor({ timeout: 60_000 });
  expect((await listen(2)).startsWith('امیر: '), 'host of the line');
  await shot('review');
});
await step('generate and play', async () => {
  await button('Generate audio').click();
  await button('Play').waitFor({ timeout: 60_000 });
  await button('Play').click();
  await button('Pause').waitFor();
  await shot('episode');
});
await step('listening to a line pauses the episode', async () => {
  await tab('Edit').click();
  await listen(2);
  await button('Play').waitFor();
});
await step('fix a word, hear it, undo', async () => {
  await button('گلِ').click();
  await page.getByLabel('Letter گ').click();
  await page.getByLabel('Vowel e, kasra').click();
  await button('Use this').click();
  await button('گِلِ').waitFor();
  expect((await listen(2)).includes('گِلِ'), 'the fixed word is spoken');
  await button('Undo changes').click();
  await button('گلِ').waitFor();
});
await step('sukun: no vowel after a letter', async () => {
  await button('خرید').click();
  await button('Letter خ').click();
  await button('Vowel none, sukun').click();
  await shot('word');
  await button('Use this').click();
  await button('خْرید').waitFor();
  expect((await listen(2)).includes('خْرید'), 'the sukun is sent to the voice');
  await button('Undo changes').click();
});
await step('pause after a word, change it, remove it', async () => {
  await button('خرید').click();
  await button('Add pause after').click();
  await button('[مکث ۲]').click();
  await button('5 seconds').click();
  await page.getByText('خرید. [مکث ۵]').waitFor();
  await button('[مکث ۵]').click();
  await button('Remove pause').click();
  await button('[مکث ۵]').waitFor({ state: 'detached' });
  await button('Undo changes').click();
});
await step('change the host of one line only', async () => {
  await button('Line 2, host Amir. Change host').click();
  await button('Give to Reza').click();
  await button('Line 2, host Reza. Change host').waitFor();
  await button('Line 3, host Amir. Change host').waitFor();
  await button('Undo changes').click();
});
await step('find and replace, marks ignored and ezafe kept', async () => {
  await button('Find and replace').click();
  await page.getByLabel('Find', { exact: true }).fill('مرد');
  await page.getByText('Found 2.').waitFor();
  await page.getByLabel('Find', { exact: true }).fill('گل');
  await page.getByLabel('Replace with').fill('سیب');
  await page.getByText('Found 1.').waitFor();
  await button('Replace all').click();
  await button('سیبِ').waitFor();
  await shot('replace');
  await button('Find and replace').click();
});
await step('update the audio', async () => {
  await button('Edit text').click();
  await script().fill(`${await script().inputValue()}\nرضا: خانه بزرگ ما`);
  await Promise.all([page.waitForRequest((r) => r.method() === 'PUT'), button('Update audio').click()]);
  await button('Play').waitFor({ timeout: 60_000 });
  await button('Fix words').click();
  await button('خانهٔ').waitFor();
});
await step('new audio is requested', async () => {
  await page.reload();
  await Promise.all([page.waitForRequest((r) => r.url().includes('/audio?v=1')), button('Play').click()]);
  await button('Pause').waitFor();
  await tab('Edit').click();
});
await step('restore an earlier version', async () => {
  await button('Earlier versions').click();
  await shot('versions');
  await button('Restore').click();
  await button('گلِ').waitFor();
  const done = remade(2);
  await button('Update audio').click();
  await done;
  await button('گلِ').waitFor();
  await shot('edit');
});
await step('sound: style, own host, music', async () => {
  await button('Undo changes').waitFor({ state: 'detached' });
  await button('Sound, hosts and music').click();
  await button('Lively').click();
  await button('Add a host').click();
  await page.getByLabel('Host name').fill('مهمان ۲');
  await page.getByText("A name can't have digits").waitFor();
  await page.getByLabel('Host name').fill('سارا');
  await button('Voice Ganji').click();
  await button('Host speed 0.9').click();
  await button('Save host').click();
  await button('Host سارا').waitFor();
  await button('Intro music').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button('Upload music').click()]);
  await chooser.setFiles({ name: 'موسیقی.wav', mimeType: 'audio/wav', buffer: tone(3) });
  await button('Use موسیقی').click();
  await button('Background music').click();
  await button('Use موسیقی').click();
  await button('Background volume Medium').click();
  await shot('sound');
  await button('Line 1, host Reza. Change host').click();
  await button('Give to سارا').click();
  expect((await listen(1)).startsWith('سارا: '), 'the own host is previewed');
  const done = remade(3);
  const [request] = await Promise.all([page.waitForRequest((r) => r.method() === 'PUT'), button('Update audio').click()]);
  const { sound } = request.postDataJSON();
  expect(sound.style === 'lively' && sound.hosts[0].voice === 'ganji' && sound.intro && sound.background, JSON.stringify(sound));
  await done;
  await button('Line 1, host سارا. Change host').waitFor();
});
await step('chapters and following the text', async () => {
  await button('Edit text').click();
  await script().fill(`# آغاز\n${await script().inputValue()}\n# پایان ۲\nرضا: تمام شد.`);
  const done = remade(4);
  await button('Update audio').click();
  await done;
  await button('Fix words').click();
  await tab('Text').click();
  const last = page.getByRole('button', { name: /^تمام شد/ }).first();
  await last.click();
  await page.locator('[aria-selected="true"]', { hasText: 'تمام شد' }).first().waitFor();
  await button('Chapters').click();
  await button('Chapter آغاز').click();
  await page.locator('[aria-selected="true"]', { hasText: 'تمام شد' }).first().waitFor({ state: 'detached' });
  await shot('follow');
});
await step('playback speed and sleep at the end of a chapter', async () => {
  await button('Playback speed 1').click();
  await button('Play at 2').click();
  await button('Chapters').click();
  await button('Chapter پایان ۲').click();
  await button('Back 15 seconds').click();
  await button('Play').click();
  await button('Pause').waitFor();
  await button('Sleep timer, Off').click();
  await button('End of chapter').click();
  const heard = await page.evaluate(() => [window.lastPlayed.playbackRate, window.lastPlayed.preservesPitch]);
  expect(heard[0] === 2 && heard[1], `speed and pitch: ${heard}`);
  await button('Play').waitFor({ timeout: 40_000 });
  await button('Sleep timer, Off').waitFor();
});
await step('continue after a reload', async () => {
  // Not in the last seconds: from there the app starts again.
  await page.getByRole('button', { name: /^آن مرد رفت/ }).first().click();
  await page.locator('[aria-selected="true"]', { hasText: 'رفت' }).first().waitFor();
  await page.reload();
  await page.locator('[aria-selected="true"]', { hasText: 'رفت' }).first().waitFor();
  await button('Playback speed 2').waitFor();
});
await step('rename, duplicate, search and sort', async () => {
  await button('More options').click();
  await button('Rename').click();
  await page.getByLabel('New title').fill('قسمت دوم');
  await button('Save title').click();
  await page.getByRole('heading', { name: 'قسمت دوم', exact: true }).waitFor();
  await button('More options').click();
  await button('Duplicate').click();
  await page.getByRole('heading', { name: 'قسمت دوم (copy)' }).waitFor();
  await page.goto(url);
  await shot('library');
  const search = page.getByLabel('Search titles and scripts');
  await search.fill('COPY');
  await button('قسمت دوم').waitFor({ state: 'detached' });
  await button('Sort: Newest').click();
  await button('Sort by Title').click();
  await button('قسمت دوم (copy)').click();
  await remove();
  await search.fill('');
  await button('قسمت دوم').click();
});
await step('delete', async () => {
  await remove();
  await page.getByText('No episodes yet').waitFor();
});
await step('skip marks', async () => {
  await button('New episode').click();
  await script().fill('کتاب من خوب است');
  await button('Skip and generate audio').click();
  await button('Play').waitFor({ timeout: 60_000 });
  await tab('Edit').click();
  await button('کتاب').waitFor();
  await remove();
  await page.getByText('No episodes yet').waitFor();
});
await browser.close();
if (problems.length) {
  console.log('Browser errors:', problems);
  process.exit(1);
}
console.log('no browser errors');
