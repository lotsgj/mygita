importScripts('media-cache.js');

const BUILD_VERSION = '__GITAVERSE_VERSION__';
const SHELL_CACHE = `gitaverse-shell-${BUILD_VERSION}`;
const MEDIA_CACHE = 'gitaverse-media-v2';
const AUDIO_PREFIX = 'gitaverse-audio-';
const CONTENT_PREFIX = 'gitaverse-content-';
const MEDIA_PREFIX = 'gitaverse-media-';
const SHELL_PREFIX = 'gitaverse-shell-';

function scopedUrl(path) {
  return new URL(path, self.registration.scope).href;
}

function isDocumentationRequest(url) {
  const scopePath = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath)) return false;
  const relative = decodeURIComponent(url.pathname.slice(scopePath.length)).replace(/^\/+/, '');
  return relative === 'docs.html'
    || relative === 'css/docs.css'
    || relative === 'js/docs.bundle.js'
    || relative.startsWith('docs/')
    || relative.startsWith('js/vendor/');
}

async function installShell() {
  const manifestResponse = await fetch(scopedUrl(`asset-manifest.json?build=${encodeURIComponent(BUILD_VERSION)}`), { cache: 'no-store' });
  if (!manifestResponse.ok) throw new Error('Could not load the Gitaverse asset manifest.');
  const manifest = await manifestResponse.clone().json();
  if (manifest.version !== BUILD_VERSION) throw new Error('The Gitaverse build and asset manifest do not match.');
  const cache = await caches.open(SHELL_CACHE);
  await cache.put(scopedUrl('asset-manifest.json'), manifestResponse);
  await Promise.all(manifest.precache.map((asset) => {
    return cache.add(new Request(scopedUrl(asset), { cache: 'reload' }));
  }));
}

self.addEventListener('install', (event) => {
  event.waitUntil(installShell());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => (
      (name.startsWith(SHELL_PREFIX) && name !== SHELL_CACHE)
      || name.startsWith(AUDIO_PREFIX)
      || name.startsWith(CONTENT_PREFIX)
      || (name.startsWith(MEDIA_PREFIX) && name !== MEDIA_CACHE)
    )).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

async function sliceRange(request, response) {
  const range = request.headers.get('range');
  if (!range) return response;
  const match = /^bytes=(\d+)-(\d*)$/i.exec(range);
  if (!match) return new Response(null, { status: 416 });
  const body = await response.arrayBuffer();
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), body.byteLength - 1) : body.byteLength - 1;
  if (start >= body.byteLength || end < start) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${body.byteLength}` } });
  const headers = new Headers(response.headers);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Content-Length', String(end - start + 1));
  headers.set('Content-Range', `bytes ${start}-${end}/${body.byteLength}`);
  return new Response(body.slice(start, end + 1), { status: 206, statusText: 'Partial Content', headers });
}

function logicalMediaRequest(url) {
  const logicalPath = url.searchParams.get('mgp');
  const version = url.searchParams.get('v');
  if (!logicalPath || !version) return null;
  return { logicalPath, version };
}

async function mediaResponse(request, identity, isAudio) {
  const cache = await MyGitaMediaCache.open(MEDIA_CACHE, self.registration.scope);
  let response = await cache.get(identity.logicalPath, identity.version);
  if (!response) {
    try {
      const network = await fetch(request.url, { cache: 'default', credentials: 'omit', mode: 'cors' });
      if (!network.ok || network.status !== 200) return network;
      await cache.put(identity.logicalPath, identity.version, network.clone());
      await cache.evictOlder(identity.logicalPath, identity.version);
      response = network;
    } catch (_) {
      response = await cache.latest(identity.logicalPath, identity.version);
      if (!response) return new Response(`This ${isAudio ? 'audio' : 'content'} is not available offline yet.`, { status: 503, headers: { 'Content-Type': 'text/plain' } });
    }
  }
  return isAudio ? sliceRange(request, response) : response;
}

async function shellResponse(request) {
  const cached = await caches.match(request, { ignoreSearch: true });
  if (cached) return cached;
  try {
    return await fetch(request);
  } catch (_) {
    if (request.mode === 'navigate') {
      return (await caches.match(scopedUrl('player.html'))) || (await caches.match(scopedUrl('offline.html')));
    }
    throw _;
  }
}

async function catalogResponse(request) {
  const cache = await caches.open(MEDIA_CACHE);
  const key = new URL(request.url);
  key.searchParams.delete('check');
  key.searchParams.delete('kit');
  try {
    const response = await fetch(request, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Catalog request failed: ${response.status}`);
    // Do not replace a usable catalog with a malformed server response.
    const catalog = await response.clone().json();
    const kit = new URL(request.url).searchParams.get('kit');
    const parseVersion = (value) => /^(\d+)\.(\d{8}-\d{6})$/.exec(String(value || ''));
    const minimum = catalog.minimum_kit_version ? parseVersion(catalog.minimum_kit_version) : null;
    const current = kit ? parseVersion(kit) : null;
    // Pass incompatible catalogs to the player to show the required-update UI,
    // while preserving the last compatible offline catalog.
    if (catalog.minimum_kit_version && (!minimum || !current || Number(minimum[1]) > Number(current[1]) || (minimum[1] === current[1] && minimum[2] > current[2]))) return response;
    await cache.put(key.href, response.clone());
    return response;
  } catch (error) {
    return (await cache.match(key.href)) || new Response('The media catalog is not available offline yet.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const isAudio = /\.(mp3|m4a|ogg|wav)$/i.test(url.pathname);
  if (url.searchParams.get('mgfresh') === '1') { event.respondWith(fetch(request, { cache: 'no-store' })); return; }
  if (url.searchParams.get('mgc') === '1') {
    event.respondWith(catalogResponse(request));
    return;
  }
  const mediaIdentity = logicalMediaRequest(url);
  if (mediaIdentity) {
    event.respondWith(mediaResponse(request, mediaIdentity, isAudio));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (isDocumentationRequest(url)) return;
  event.respondWith(shellResponse(request));
});
