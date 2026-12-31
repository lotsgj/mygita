import test from 'node:test';
import assert from 'node:assert/strict';
import { DirectoryMediaSource, FilesMediaSource, RemoteMediaSource } from '../../js/media-source.js';
import { mediaCacheKey, normalizeMediaCatalog, resolveRemoteMediaUrl, safeMediaPath, selectMediaMount } from '../../js/media-contract.js';

const catalog = {
  content_kit_version: '4.20261108-061242',
  minimum_kit_version: '4.20261108-061242',
  content_version: '2026.11.03.2',
  mounts: [
    { mount_id: 'books', prefix: 'book/', remote: 'https://books.example/', local: 'media', inventories: [{ id: 'books', path: 'files.json', hash: 'f'.repeat(64) }] },
    { mount_id: 'gita', prefix: 'book/bhagavad-gita/', remote: 'https://gita.example/', local: 'media', inventories: [{ id: 'gita', path: 'files.json', hash: 'e'.repeat(64) }] },
    ...['audio', 'image', 'video', 'deck', 'docs'].map((prefix) => ({ mount_id: prefix, prefix: `${prefix}/`, remote: 'https://media.example/', local: 'media', inventories: [{ id: prefix, path: 'files.json', hash: 'd'.repeat(64) }] }))
  ],
  books: [{ book_id: 'bhagavad-gita', manifest: 'book/bhagavad-gita/manifest.json', manifest_hash: 'a'.repeat(64) }]
};
const hash = (index) => String(index).padStart(64, '0');
const manifestPaths = [
  'book/bhagavad-gita/verses/catalog.csv', ...['sa', 'en', 'kn'].map((language) => `book/bhagavad-gita/verses/master_${language}.csv`),
  'book/bhagavad-gita/registry/verses/collection.csv', ...['sa', 'en', 'kn'].map((language) => `book/bhagavad-gita/registry/verses/collection_${language}.csv`),
  'book/bhagavad-gita/registry/audio/collection.csv', 'book/bhagavad-gita/registry/image/collection.csv'
].sort();
const manifest = {
  content_kit_version: catalog.content_kit_version,
  book_id: 'bhagavad-gita',
  content_version: catalog.content_version,
  collections: [{ content_type: 'verse', registry: 'book/bhagavad-gita/registry/verses/collection.csv', defaults: 'book/bhagavad-gita/registry/verses/collection.csv', parts: { text: { variants: 'book/bhagavad-gita/registry/verses/collection.csv' } } }],
  runtime_view: { verses: { catalog: 'book/bhagavad-gita/verses/catalog.csv', masters: Object.fromEntries(['sa', 'en', 'kn'].map((language) => [language, `book/bhagavad-gita/verses/master_${language}.csv`])) }, registries: {
    verses: { structural: 'book/bhagavad-gita/registry/verses/collection.csv', localized: Object.fromEntries(['sa', 'en', 'kn'].map((language) => [language, `book/bhagavad-gita/registry/verses/collection_${language}.csv`])) },
    audio: 'book/bhagavad-gita/registry/audio/collection.csv',
    images: 'book/bhagavad-gita/registry/image/collection.csv'
  } },
  experiences: [{ id: 'gita-700', files: manifestPaths }],
  files: manifestPaths.map((path, index) => ({ path, hash: hash(index + 1) }))
};

test('logical media paths are strict and namespace based', () => {
  assert.equal(safeMediaPath('book/bhagavad-gita/manifest.json'), 'book/bhagavad-gita/manifest.json');
  for (const value of ['', '../outside', 'book/../outside', '/rooted', 'https://other.example/file', 'book\\bad.csv', 'unknown/file']) assert.throws(() => safeMediaPath(value));
});

test('Content-Kit 4 mounts use longest explicit prefix and content-addressed URLs', () => {
  const normalized = normalizeMediaCatalog(catalog);
  assert.equal(selectMediaMount(normalized, 'book/bhagavad-gita/manifest.json').remote, 'https://gita.example/');
  const resolved = new URL(resolveRemoteMediaUrl(normalized, 'book/bhagavad-gita/manifest.json', 'a'.repeat(64)));
  assert.equal(resolved.origin, 'https://gita.example');
  assert.equal(resolved.searchParams.get('v'), 'a'.repeat(64));
  assert.equal(resolved.searchParams.get('mgp'), 'book/bhagavad-gita/manifest.json');
  assert.equal(mediaCacheKey('audio/bhagavad-gita/a.mp3', '2'), 'audio/bhagavad-gita/a.mp3@2');
});

test('invalid mounts and legacy schemas fail', () => {
  assert.throws(() => normalizeMediaCatalog({ ...catalog, mounts: [{ prefix: 'book', remote: 'https://x.example/', local: 'media' }] }), /end with/);
  assert.throws(() => normalizeMediaCatalog({ ...catalog, mounts: [{ prefix: 'book/', remote: 'http://x.example/', local: 'media', inventories: catalog.mounts[0].inventories }] }), /HTTPS/);
  assert.throws(() => normalizeMediaCatalog({ ...catalog, mounts: [{ prefix: 'book/', remote: 'https://x.example/', local: '../media', inventories: catalog.mounts[0].inventories }] }), /one folder/);
  assert.throws(() => normalizeMediaCatalog({ ...catalog, content_kit_version: '3.0' }), /Content-Kit 4/);
});

test('a newer required kit blocks media before it is opened', () => {
  assert.throws(() => normalizeMediaCatalog({ ...catalog, minimum_kit_version: '4.99999999-999999' }), (error) => error.code === 'KIT_UPDATE_REQUIRED');
  assert.doesNotThrow(() => normalizeMediaCatalog(catalog));
});

test('remote source checks its catalog once per app session and refreshes only when asked', async () => {
  const requests = [];
  const source = new RemoteMediaSource({
    rootUrl: 'https://catalog.example/',
    fetchImpl: async (url, options) => {
      requests.push({ url: new URL(url), options });
      const pathname = new URL(url).pathname;
      const body = pathname === '/catalog.json' ? catalog : pathname === '/book/bhagavad-gita/manifest.json' ? manifest : null;
      return { ok: Boolean(body), status: body ? 200 : 404, text: async () => JSON.stringify(body) };
    }
  });
  assert.equal((await source.loadBook('bhagavad-gita')).book_id, 'bhagavad-gita');
  assert.equal(requests[0].options.cache, 'no-store');
  assert.equal(requests[1].options.cache, 'default');
  assert.equal(requests[1].url.searchParams.get('mgp'), 'book/bhagavad-gita/manifest.json');
  assert.throws(() => source.resolveMedia('https://cdn.example/legacy.mp3'));
  await source.loadBook('bhagavad-gita');
  assert.equal(requests.length, 2, 'a second load reuses the session catalog and book manifest');
  await source.loadCatalog({ refresh: true });
  assert.equal(requests.length, 3, 'an explicit refresh checks the catalog again');
  assert.equal(requests[2].url.pathname, '/catalog.json');
});

test('media sync fetches only changed metadata and leaves changed binaries lazy', async () => {
  const metadataPath = 'book/bhagavad-gita/verses/master_en.csv';
  const audioPath = 'audio/bhagavad-gita/example/1.1.mp3';
  const oldManifest = structuredClone(manifest);
  oldManifest.files.push({ path: audioPath, hash: 'b'.repeat(64) });
  const newManifest = structuredClone(oldManifest);
  newManifest.files.find((entry) => entry.path === metadataPath).hash = 'c'.repeat(64);
  newManifest.files.find((entry) => entry.path === audioPath).hash = 'd'.repeat(64);
  const freshCatalog = structuredClone(catalog);
  freshCatalog.content_version = '2026.11.04.1';
  freshCatalog.books[0].manifest_hash = 'e'.repeat(64);
  let catalogReads = 0;
  const requests = [];
  const source = new RemoteMediaSource({
    rootUrl: 'https://catalog.example/',
    fetchImpl: async (url, options) => {
      const parsed = new URL(url); requests.push({ path: parsed.pathname.replace(/^\//, ''), options });
      let body = null;
      if (parsed.pathname === '/catalog.json') body = ++catalogReads === 1 ? catalog : freshCatalog;
      else if (parsed.pathname === '/book/bhagavad-gita/manifest.json') body = parsed.searchParams.get('v') === 'e'.repeat(64) ? newManifest : oldManifest;
      else if (parsed.pathname === `/${metadataPath}`) return { ok: true, status: 200, text: async () => 'changed metadata' };
      else if (parsed.pathname === `/${audioPath}`) return { ok: true, status: 200, text: async () => 'binary' };
      return { ok: Boolean(body), status: body ? 200 : 404, text: async () => JSON.stringify(body) };
    }
  });
  await source.loadBook('bhagavad-gita');
  const update = await source.checkForUpdates();
  assert.deepEqual(update, { changed: true, books: ['bhagavad-gita'] });
  const afterInitial = requests.slice(2).map((request) => request.path);
  assert.ok(afterInitial.includes(metadataPath), 'changed CSV is prefetched');
  assert.ok(!afterInitial.includes(audioPath), 'changed audio stays lazy');
  assert.equal(source.applyPendingUpdate(), true);
  assert.match(source.resolveMedia(audioPath), new RegExp(`v=${'d'.repeat(64)}`));
});

function mockDirectory(files, name = 'media') {
  const directory = (prefix = '') => ({ kind: 'directory', name, async getDirectoryHandle(part) { return directory(`${prefix}${part}/`); }, async getFileHandle(part) { const key = `${prefix}${part}`; if (!files.has(key)) throw new Error(`Missing ${key}`); return { async getFile() { return { name: part, text: async () => files.get(key) }; } }; } });
  return directory();
}

test('directory source resolves the selected mount and owns object URLs', async () => {
  const files = new Map([['catalog.json', JSON.stringify(catalog)], ['book/bhagavad-gita/manifest.json', JSON.stringify(manifest)], ['image/bhagavad-gita/hero.webp', 'image']]);
  const revoked = [];
  const source = new DirectoryMediaSource({ directoryHandle: mockDirectory(files), createObjectUrl: (file) => `blob:${file.name}`, revokeObjectUrl: (url) => revoked.push(url) });
  await source.loadBook('bhagavad-gita');
  assert.equal(await source.resolveMedia('image/bhagavad-gita/hero.webp'), 'blob:hero.webp');
  source.release();
  assert.deepEqual(revoked, ['blob:hero.webp']);
});

test('file-list source strips the selected media folder prefix', async () => {
  const values = new Map([['catalog.json', JSON.stringify(catalog)], ['book/bhagavad-gita/manifest.json', JSON.stringify(manifest)]]);
  const files = [...values].map(([relative, value]) => ({ name: relative.split('/').at(-1), webkitRelativePath: `media/${relative}`, text: async () => value }));
  assert.equal((await new FilesMediaSource({ fileList: files }).loadBook('bhagavad-gita')).book_id, 'bhagavad-gita');
});

test('non-default local mount produces a clear folder error', async () => {
  const custom = { ...catalog, mounts: catalog.mounts.map((mount) => ({ ...mount, local: 'media2' })) };
  const source = new DirectoryMediaSource({ directoryHandle: mockDirectory(new Map([['catalog.json', JSON.stringify(custom)]])) });
  await source.loadCatalog();
  await assert.rejects(source.readText('book/bhagavad-gita/manifest.json'), /requires local folder "media2"/);
});

test('fresh catalog verification rejects failed, invalid and incompatible responses', async () => {
  const { verifyFreshCompatibleCatalog } = await import('../../js/media-source.js');
  let value = catalog;
  const fetchImpl = async (url, options) => {
    assert.equal(new URL(url).searchParams.get('mgfresh'), '1');
    assert.equal(options.cache, 'no-store');
    return { ok: true, async json() { return value; } };
  };
  assert.equal(await verifyFreshCompatibleCatalog({ rootUrl: 'https://media.example/', fetchImpl }), true);
  value = { ...catalog, minimum_kit_version: '4.99999999-999999' };
  await assert.rejects(verifyFreshCompatibleCatalog({ rootUrl: 'https://media.example/', fetchImpl }), { code: 'KIT_UPDATE_REQUIRED' });
  value = {};
  await assert.rejects(verifyFreshCompatibleCatalog({ rootUrl: 'https://media.example/', fetchImpl }));
  await assert.rejects(verifyFreshCompatibleCatalog({ rootUrl: 'https://media.example/', fetchImpl: async () => { throw new Error('offline'); } }));
});

test('product registry changes are staged without loading book manifests or inventories', async () => {
  const { createHash } = await import('node:crypto');
  const bytes = (text) => createHash('sha256').update(text).digest('hex');
  const path = 'registry/products_en.csv';
  const one = 'product_id#name#short_name#description\ngita#One##\n';
  const two = 'product_id#name#short_name#description\ngita#Two##\n';
  const old = structuredClone(catalog); const fresh = structuredClone(catalog);
  old.mounts.push({ mount_id: 'registry', prefix: 'registry/', remote: 'https://media.example/', local: 'media', inventories: [{ id: 'r', path: 'files.json', hash: 'd'.repeat(64) }] });
  fresh.mounts = structuredClone(old.mounts);
  old.product_config = { schema_version: 1, product_names: { en: { path, hash: bytes(one) } } };
  fresh.product_config = { schema_version: 1, product_names: { en: { path, hash: bytes(two) } } };
  let count = 0; const requested = [];
  const source = new RemoteMediaSource({ rootUrl: 'https://catalog.example/', validateProductConfiguration: async ({ files }) => {
    assert.equal(files.get(path), two);
    return { blocking: [], warnings: [] };
  }, fetchImpl: async (url) => {
    const parsed = new URL(url); requested.push(parsed.pathname);
    if (parsed.pathname === '/catalog.json') return { ok: true, text: async () => JSON.stringify(++count === 1 ? old : fresh) };
    if (parsed.pathname === `/${path}`) return { ok: true, text: async () => two };
    assert.fail(`Unexpected request ${parsed.pathname}`);
  } });
  await source.loadCatalog();
  const result = await source.checkForUpdates([]);
  assert.equal(result.changed, true);
  assert.equal(result.productConfigurationChanged, true);
  assert.equal(source.catalog.product_config.product_names.en.hash, bytes(one));
  assert.ok(source.applyPendingUpdate());
  assert.equal(source.catalog.product_config.product_names.en.hash, bytes(two));
  assert.ok(!requested.some((value) => value.endsWith('manifest.json') || value.endsWith('files.json')));
});

test('invalid product metadata never replaces the active catalog', async () => {
  const old = structuredClone(catalog); const fresh = structuredClone(catalog);
  old.mounts.push({ mount_id: 'registry', prefix: 'registry/', remote: 'https://media.example/', local: 'media', inventories: [{ id: 'r', path: 'files.json', hash: 'd'.repeat(64) }] });
  fresh.mounts = structuredClone(old.mounts);
  fresh.product_config = { schema_version: 1, product_names: { en: { path: 'registry/names.csv', hash: 'a'.repeat(64) } } };
  let count = 0;
  const source = new RemoteMediaSource({ rootUrl: 'https://catalog.example/', validateProductConfiguration: async () => ({ blocking: [], warnings: [] }), fetchImpl: async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname === '/catalog.json') return { ok: true, text: async () => JSON.stringify(++count === 1 ? old : fresh) };
    return { ok: true, text: async () => 'corrupt' };
  } });
  await source.loadCatalog();
  source.pendingUpdate = { catalog: old, books: new Map() };
  const result = await source.checkForUpdates([]);
  assert.equal(result.changed, false);
  assert.equal(result.diagnostics[0].code, 'hash_mismatch');
  assert.equal(source.pendingUpdate, null);
  assert.equal(source.catalog.product_config, undefined);
});

test('file-mode product configuration validates root files without a manifest', async () => {
  const { createHash } = await import('node:crypto');
  const entries = {
    products: ['registry/products.csv', 'product_id#enabled#order#source_language#default_content_language#content_languages#default_book_id#default_experience_id#journey_book_id#journey_experience_id\ngita#true#1#sa#en#sa,en#bhagavad-gita#chant#bhagavad-gita#chant\n'],
    product_books: ['registry/product-books.csv', 'product_id#book_id#enabled#order\ngita#bhagavad-gita#true#1\n'],
    book_experiences: ['registry/book-experiences.csv', 'book_id#experience_id#template_id#enabled#order\nbhagavad-gita#chant#player-4#true#1\n'],
    product_names: ['registry/products_en.csv', 'product_id#name#short_name#description\ngita#Gita##\n'],
    book_names: ['registry/books_en.csv', 'book_id#name#short_name#description\nbhagavad-gita#Gita##\n'],
    experience_names: ['registry/experiences_en.csv', 'book_id#experience_id#name#kicker#note#description#features\nbhagavad-gita#chant#Chant####\n']
  };
  const root = structuredClone(catalog); root.mounts.push({ mount_id: 'registry', prefix: 'registry/', remote: 'https://media.example/', local: 'media', inventories: [{ id: 'r', path: 'files.json', hash: 'd'.repeat(64) }] });
  root.product_config = { schema_version: 1 };
  const files = [];
  for (const [key, [path, text]] of Object.entries(entries)) {
    const reference = { path, hash: createHash('sha256').update(text).digest('hex') };
    root.product_config[key] = key.endsWith('_names') ? { en: reference } : reference;
    files.push({ name: path.split('/').at(-1), webkitRelativePath: `media/${path}`, text: async () => text });
  }
  files.push({ name: 'catalog.json', webkitRelativePath: 'media/catalog.json', text: async () => JSON.stringify(root) });
  const source = new FilesMediaSource({ fileList: files });
  const snapshot = await source.stageProductConfiguration(await source.loadCatalog());
  assert.equal(snapshot.files.size, 6);
  assert.equal(source.books.size, 0);
});


test('invalid product metadata does not block an independent book update', async () => {
  const old = structuredClone(catalog); const fresh = structuredClone(catalog);
  old.mounts.push({ mount_id: 'registry', prefix: 'registry/', remote: 'https://media.example/', local: 'media', inventories: [{ id: 'r', path: 'files.json', hash: 'd'.repeat(64) }] });
  fresh.mounts = structuredClone(old.mounts);
  old.product_config = { schema_version: 1, product_names: { en: { path: 'registry/names.csv', hash: 'b'.repeat(64) } } };
  fresh.product_config = { schema_version: 1, product_names: { en: { path: 'registry/names.csv', hash: 'a'.repeat(64) } } };
  fresh.books[0].manifest_hash = 'e'.repeat(64);
  let catalogReads = 0;
  const source = new RemoteMediaSource({ rootUrl: 'https://catalog.example/', validateProductConfiguration: async () => ({ blocking: [], warnings: [] }), fetchImpl: async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname === '/catalog.json') return { ok: true, text: async () => JSON.stringify(++catalogReads === 1 ? old : fresh) };
    if (parsed.pathname === '/registry/names.csv') return { ok: true, text: async () => 'corrupt' };
    if (parsed.pathname === '/book/bhagavad-gita/manifest.json') return { ok: true, text: async () => JSON.stringify(manifest) };
    throw new Error(`unexpected ${parsed.pathname}`);
  } });
  await source.loadBook('bhagavad-gita');
  const result = await source.checkForUpdates();
  assert.equal(result.changed, true);
  assert.deepEqual(result.books, ['bhagavad-gita']);
  assert.equal(result.diagnostics[0].code, 'hash_mismatch');
  assert.equal(source.productConfigurationDiagnostic.code, 'hash_mismatch');
  assert.equal(source.applyPendingUpdate(), true);
  assert.equal(source.catalog.books[0].manifest_hash, 'e'.repeat(64));
  assert.equal(source.catalog.product_config.product_names.en.hash, 'b'.repeat(64));
});

test('product registry files are fetched concurrently before validation', async () => {
  const { createHash } = await import('node:crypto');
  const text = { 'registry/a.csv':'alpha', 'registry/b.csv':'beta' };
  const ref = (path) => ({ path, hash:createHash('sha256').update(text[path]).digest('hex') });
  const root = structuredClone(catalog);
  root.mounts.push({ mount_id:'registry', prefix:'registry/', remote:'https://media.example/', local:'media', inventories:[{id:'r',path:'files.json',hash:'d'.repeat(64)}] });
  root.product_config = { schema_version:1, a:ref('registry/a.csv'), b:ref('registry/b.csv') };
  const started=[]; let release; const gate = new Promise((resolve)=>{release=resolve});
  const source = new RemoteMediaSource({rootUrl:'https://catalog.example/',validateProductConfiguration:async()=>({blocking:[],warnings:[]}),fetchImpl:async(url)=>{const name=new URL(url).pathname.slice(1);started.push(name);await gate;return {ok:true,text:async()=>text[name]};}});
  const pending=source.stageProductConfiguration(normalizeMediaCatalog(root,{catalogRoot:'https://catalog.example/'}));
  await new Promise((resolve)=>setTimeout(resolve,20));
  try { assert.deepEqual(started.sort(),['registry/a.csv','registry/b.csv']); } finally { release(); }
  const snapshot=await pending; assert.equal(snapshot.files.size,2);
});

test('background checks detect an unopened book by catalog hash without fetching its manifest', async () => {
  const old = structuredClone(catalog); const fresh = structuredClone(catalog);
  fresh.books[0].manifest_hash = 'e'.repeat(64);
  let reads = 0; const requests = [];
  const source = new RemoteMediaSource({ rootUrl: 'https://catalog.example/', fetchImpl: async (url) => {
    requests.push(new URL(url).pathname);
    if (new URL(url).pathname !== '/catalog.json') throw new Error('Unexpected unopened book request');
    return { ok: true, text: async () => JSON.stringify(++reads === 1 ? old : fresh) };
  } });
  await source.loadCatalog();
  const result = await source.checkForUpdates([]);
  assert.equal(result.changed, true);
  assert.deepEqual(result.books, ['bhagavad-gita']);
  assert.deepEqual(requests, ['/catalog.json', '/catalog.json']);
  assert.equal(source.applyPendingUpdate(), true);
  assert.equal(source.catalog.books[0].manifest_hash, 'e'.repeat(64));
});
