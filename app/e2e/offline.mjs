// Everything that must work without a connection, in Chrome, against a real server with an empty data folder.
// Usage: node e2e/offline.mjs <url> <access code> [folder for screenshots]
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const [url, code, shots] = process.argv.slice(2);
if (!url || !code) throw new Error('Usage: node e2e/offline.mjs <url> <access code> [screenshot folder]');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 430, height: 930 }, acceptDownloads: true });
const page = await context.newPage();
page.setDefaultTimeout(15_000);
const problems = [];
page.on('pageerror', (e) => problems.push(String(e)));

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
const shot = (name) => shots && page.screenshot({ path: `${shots}/${name}.png` });
const expect = (ok, what) => {
  if (!ok) throw new Error(what);
};
async function step(name, action) {
  try {
    await action();
    console.log('ok  ', name);
  } catch (e) {
    console.log('FAIL', name, String(e).split('\n').slice(0, 3).join(' '));
    if (problems.length) console.log('Browser errors:', problems);
    await shot('fail-offline');
    await browser.close();
    process.exit(1);
  }
}
const headers = { 'X-Access-Code': code, 'Content-Type': 'application/json' };
const server = async (path, options) => (await fetch(`${url.replace(/\/$/, '')}/api${path}`, { headers, ...options })).json();
async function until(check, what) {
  for (let i = 0; i < 100; i += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`never happened: ${what}`);
}
async function make(title, text) {
  const { id } = await server('/episodes', { method: 'POST', body: JSON.stringify({ title, script: text, marked: true }) });
  await until(async () => (await server(`/episodes/${id}`)).status === 'done', `${title} is made`);
  return id;
}
const position = () => page.evaluate(() => window.lastPlayed.currentTime);
async function exported(name) {
  const [file] = await Promise.all([page.waitForEvent('download'), button(name).click()]);
  return { name: file.suggestedFilename(), text: await readFile(await file.path(), 'utf8') };
}

await page.addInitScript(() => {
  const { play } = HTMLMediaElement.prototype;
  HTMLMediaElement.prototype.play = function (...args) {
    window.lastPlayed = this;
    return play.apply(this, args);
  };
});
const first = await make(
  'قسمت اول',
  '# آغاز\nرضا: این کتابِ جدیدِ دوستِ من است. امروز هوا خیلی خوب است.\nامیر: آن مرد به خانه رفت و خوابید.\n# پایان\nرضا: تا قسمت بعد خدانگهدار. روز خوبی داشته باشید.',
);
await make('قسمت دوم', 'امیر: دریا آرام بود.');

await step('online: connect, download one episode', async () => {
  await page.goto(url);
  await go('Settings');
  await page.getByLabel('Access code').fill(code);
  await button('Connect').click();
  await page.getByText('Connected.').waitFor();
  await go('Episodes');
  await button('Options for قسمت اول').click();
  await button('Download').click();
  await button('Remove download').waitFor();
  await button('Close').click();
  await until(() => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('copies') ?? '{}')).length === 2), 'both texts are kept');
  await until(() => page.evaluate(async () => Boolean(await caches.match('/'))), 'the app itself is kept');
});

await step('1–2 the app and the library open offline', async () => {
  await context.setOffline(true);
  await page.goto(url);
  await page.getByText('You are offline').waitFor();
  await button('قسمت اول').waitFor();
  await button('قسمت دوم').waitFor();
});
await step('3 search inside scripts', async () => {
  const search = page.getByLabel('Search titles and scripts');
  await search.fill('كتاب جديد'); // Arabic letters, no marks
  await page.getByText('این کتاب جدید دوست من').waitFor();
  expect((await button('قسمت دوم').count()) === 0, 'only the matching episode');
  await shot('search');
  await search.fill('');
});
await step('4 favourites, 5 played, 6 filters', async () => {
  await button('Options for قسمت دوم').click();
  await button('Add to favourites').click();
  await button('Show Favourites').click();
  await button('قسمت اول').waitFor({ state: 'detached' });
  await button('Options for قسمت دوم').click();
  await button('Mark as played').click();
  await button('Show Unplayed').click();
  await button('قسمت دوم').waitFor({ state: 'detached' });
  await button('Show Downloaded').click();
  await button('قسمت اول').waitFor();
  await button('Show All').click();
});
await step('7 a downloaded episode plays, with its text', async () => {
  await button('قسمت اول').click();
  await button('Play').click();
  await button('Pause').waitFor();
  await until(async () => (await position()) > 0.5, 'it plays');
  expect((await page.evaluate(() => window.lastPlayed.src)).startsWith('blob:'), 'from this device');
  await page.locator('[aria-selected="true"]', { hasText: 'کتاب' }).first().waitFor();
});
await step('8 repeat a sentence', async () => {
  await page.getByRole('button', { name: /^امروز هوا/ }).first().click();
  const start = await position();
  await button('Repeat, Off').click();
  await button('This sentence').click();
  let back = 0;
  let last = start;
  await until(async () => {
    const now = await position();
    if (now < last - 0.5) back += 1;
    last = now;
    return back >= 2;
  }, 'the sentence starts again');
  expect(Math.abs((await position()) - start) < 6, 'stays in the sentence');
  await button('Repeat, Sentence').click();
  await button('Repeat off').click();
});
await step('9 a bookmark with a note', async () => {
  await button('Pause').click();
  await button('Add a bookmark here').click();
  await tab('Bookmarks (1)').click();
  await page.getByRole('button', { name: /^Edit the note at/ }).click();
  await page.getByLabel('Note', { exact: true }).fill('برای بعد');
  await button('Save note').click();
  await page.getByText('برای بعد').waitFor();
  await shot('bookmarks');
});
await step('10 export the script and subtitles', async () => {
  await button('More options').click();
  const text = await exported('Export the script');
  expect(text.name === 'قسمت اول.txt' && text.text.startsWith('# آغاز\nرضا: این کتابِ'), JSON.stringify(text));
  const subtitles = await exported('Export subtitles');
  expect(/^1\n00:00:0\d,\d{3} --> 00:00:\d\d,\d{3}\nاین کتاب جدید دوست من است/.test(subtitles.text), subtitles.text.slice(0, 200));
  await button('Close').click();
});
await step('the player stays while looking around', async () => {
  await button('Play').click();
  await button('Pause').waitFor();
  await page.goBack();
  await button('Pause the episode').waitFor();
  const before = await position();
  await until(async () => (await position()) !== before, 'it goes on');
  await shot('mini-player');
  await button('Pause the episode').click();
});
await step('11 jump length, 12 listening time, dark colours', async () => {
  await go('Settings');
  await button('Jump 5 seconds').click();
  const today = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('listening') ?? '{}'))[0] ?? 0);
  expect(today > 3 && today < 60, `seconds listened: ${today}`);
  await button('Colours: Dark').click();
  await shot('settings-dark');
  await go('Episodes');
  await button('Open قسمت اول, now playing').click();
  await button('Back 5 seconds').waitFor();
});
await step('13 a template, 14 length, 15 check, 16 undo', async () => {
  await page.goto(url);
  await go('Drafts');
  await button('Start from a template').click();
  await button('Conversation').click();
  await until(async () => (await script().inputValue()).includes('امیر: من هم امیر هستم'), 'the template is there');
  await script().fill('رضا: سلام سلام دوستان\nسارا: خوبی؟');
  await page.getByText('5 words · about 5 s', { exact: true }).waitFor();
  await button('2 things to check').click();
  await page.getByText('“سلام” is written twice in a row.').waitFor();
  await page.getByText('“سارا” is not a host').waitFor();
  await shot('check');
  await button('Go to line 2').click();
  await until(() => script().evaluate((el) => el.selectionStart === 22 && document.activeElement === el), 'line 2 is selected');
  await button('Undo').click();
  await until(async () => (await script().inputValue()).includes('امیر: من هم امیر هستم'), 'undone');
  await button('Redo').click();
  await until(async () => (await script().inputValue()).startsWith('رضا: سلام سلام'), 'redone');
});
await step('13 save a template, 17 several drafts', async () => {
  await page.getByLabel('Title', { exact: true }).last().fill('الگو');
  await button('Script options').click();
  await button('Save as template').click();
  await page.goBack();
  await button('New draft').click();
  await script().fill('امیر: این یک پیش‌نویس دوم است.');
  await page.goBack();
  await button('Draft الگو').waitFor();
  await button('Draft امیر: این یک پیش‌نویس دوم است.').waitFor();
  await page.reload();
  await button('Draft الگو').waitFor();
  await button('Start from a template').click();
  await button('الگو').waitFor();
  await button('Close').click();
  await shot('drafts');
});
await step('18 work waits for the connection', async () => {
  await button('Draft امیر: این یک پیش‌نویس دوم است.').click();
  await page.getByLabel('Title', { exact: true }).last().fill('قسمت سوم');
  await button('Make when online').click();
  await page.getByText('Waiting to be sent').waitFor();
  await go('Episodes');
  await button('قسمت اول').click();
  await tab('Edit').click();
  await button('Edit text').click();
  await script().fill('رضا: متن تازه.');
  await button('Update when online').click();
  await page.getByText('Your changes to this episode are waiting').waitFor();
  await page.reload(); // it also survives closing the app
  expect((await server('/episodes')).length === 2, 'nothing was sent yet');
});
await step('18 and is sent once when it is back', async () => {
  await context.setOffline(false);
  await until(async () => {
    const list = await server('/episodes');
    return list.length === 3 && list.every((e) => e.status === 'done');
  }, 'the server has it');
  expect((await server(`/episodes/${first}`)).script.includes('تازه'), 'the edit arrived');
  await page.goto(url);
  await button('قسمت سوم').waitFor();
  expect((await server('/episodes')).length === 3, 'only once');
});
await step('19 an edit made elsewhere is not overwritten', async () => {
  await button('قسمت اول').click();
  await tab('Edit').click();
  await context.setOffline(true);
  await button('Edit text').click();
  await script().fill('رضا: از این دستگاه.');
  await button('Update when online').click();
  await server(`/episodes/${first}`, { method: 'PUT', body: JSON.stringify({ script: 'رضا: از جای دیگر.' }) });
  await until(async () => (await server(`/episodes/${first}`)).status === 'done', 'the other edit is made');
  await context.setOffline(false);
  await page.goto(url);
  await go('Drafts');
  await page.getByText('was changed somewhere else').waitFor();
  expect((await server(`/episodes/${first}`)).script.includes('دیگر'), 'the other edit is still there');
  page.once('dialog', (d) => d.accept());
  await button('Discard').click();
});
await step('19 automatic downloads, 20 storage', async () => {
  await go('Settings');
  await page.getByLabel('Download new episodes automatically').click();
  await make('قسمت چهارم', 'رضا: این خودش می‌آید.');
  await go('Episodes');
  await page.reload();
  await button('قسمت چهارم').waitFor();
  await go('Settings');
  await page.getByText(/^2 downloaded, /).waitFor();
  await shot('settings');
  page.once('dialog', (d) => d.accept());
  await button('Remove all downloads').click();
  await page.getByText('No episodes are downloaded.').waitFor();
  expect((await page.evaluate(async () => (await (await caches.open('podcast-files')).keys()).filter((r) => r.url.includes('.mp3')).length)) === 0, 'the files are gone');
});
await browser.close();
for (const { id } of await server('/episodes')) await fetch(`${url.replace(/\/$/, '')}/api/episodes/${id}`, { method: 'DELETE', headers });
if (problems.length) {
  console.log('Browser errors:', problems);
  process.exit(1);
}
console.log('no browser errors');
