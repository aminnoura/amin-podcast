// Lets the web app open without a connection. Episodes themselves are kept by the app (src/lib/files.web.ts).
const CACHE = 'podcast-app';
const EXTRAS = ['/manifest.json', '/favicon.ico', '/icon-192.png'];
const PAGE_WAIT = 4000; // ms, then the saved page is used

/** Files whose names change with their content, so a saved one is never out of date. */
const filesIn = (text) => [...new Set(text.match(/\/_expo\/static\/[^"'\s\\]+?\.(?:js|css)|\/assets\/[^"'\s\\]+?\.[0-9a-f]{32}\.\w+/g))];

async function saved(cache, url) {
  const found = await cache.match(url);
  if (found) return found;
  await cache.add(url);
  return cache.match(url);
}

/** The scripts of a page, and the screens and pictures that those scripts load later. */
async function savedFiles(cache, html) {
  const scripts = filesIn(html);
  const texts = await Promise.all(scripts.map(async (url) => (await saved(cache, url)).text()));
  const later = texts.flatMap(filesIn);
  await Promise.all(later.map((url) => saved(cache, url)));
  return [...scripts, ...later];
}

/** Saves a page only after all of its files, so what is saved always works. */
async function keepPage(response) {
  const html = await response.clone().text();
  if (!response.ok || !filesIn(html).length) return; // an error page of a proxy, for example
  const cache = await caches.open(CACHE);
  const before = await (await cache.match('/'))?.text();
  if (before === html) return;
  const wanted = await savedFiles(cache, html);
  // A page of the last version may still be open.
  if (before) wanted.push(...(await savedFiles(cache, before).catch(() => [])));
  await cache.put('/', response);
  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/_expo/static/') && !wanted.includes(pathname)) await cache.delete(request);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      await keepPage(await fetch('/', { cache: 'no-cache' }));
      const cache = await caches.open(CACHE);
      await Promise.all(EXTRAS.map((url) => cache.add(url).catch(() => {})));
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

async function openPage(event) {
  const network = fetch(event.request);
  event.waitUntil(network.then((response) => keepPage(response.clone())).catch(() => {}));
  const page = await caches.match('/', { cacheName: CACHE });
  if (!page) return network;
  const late = new Promise((resolve) => setTimeout(() => resolve(page.clone()), PAGE_WAIT));
  return Promise.race([network.then((response) => (response.status >= 500 ? page : response)).catch(() => page), late]);
}

async function openFile(request) {
  const kept = await caches.match(request, { cacheName: CACHE });
  if (kept) return kept;
  const response = await fetch(request);
  if (response.ok) {
    const copy = response.clone();
    caches.open(CACHE).then((cache) => cache.put(request, copy));
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') event.respondWith(openPage(event));
  else if (/^\/(_expo\/static|assets)\//.test(url.pathname) || EXTRAS.includes(url.pathname)) event.respondWith(openFile(request));
});
