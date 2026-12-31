import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { projectMediaCatalog } from '../../js/stage-b-catalog.js';

const root = path.resolve(import.meta.dirname, '../fixtures/stage-b-v2/media');
async function snapshot(disableYoga = false) {
  const catalog = JSON.parse(await readFile(path.join(root, 'catalog.json'), 'utf8'));
  const files = new Map();
  async function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (value.path && value.hash) {
      let text = await readFile(path.join(root, value.path), 'utf8');
      if (disableYoga && value.path.endsWith('product-book-experiences.csv')) {
        text = text.replace('sukta#ganesha-atharva#sukta-chant#true', 'sukta#ganesha-atharva#sukta-chant#false');
        value.hash = createHash('sha256').update(text).digest('hex');
      }
      files.set(value.path, text); return;
    }
    await Promise.all(Object.values(value).map(visit));
  }
  await visit(catalog.product_config);
  return { catalog, files };
}

test('Media availability hides a disabled experience and its empty product', async () => {
  const products = await projectMediaCatalog(await snapshot(true), { language: 'en' });
  assert.ok(!products.some((p) => p.id === 'sukta'));
});

test('Media projection uses interface-language names and resolves the default', async () => {
  const products = await projectMediaCatalog(await snapshot(), { language: 'kn' });
  const sukta = products.find((p) => p.id === 'sukta');
  assert.equal(sukta.name, 'ಸೂಕ್ತಗಳು');
  assert.equal(sukta.books[0].name, 'ಗಣೇಶ ಅಥರ್ವಶೀರ್ಷ');
  assert.equal(sukta.books[0].id, 'ganesha-atharva');
  assert.equal(sukta.books[0].experiences[0].id, 'sukta-chant');
  assert.equal(sukta.defaultExperience.experienceId, 'sukta-chant');
});

test('the selected Media version projects each available product and book', async () => {
  const mediaRoot = process.env.MYGITA_MEDIA_ROOT || path.resolve(import.meta.dirname, '../../../../media');
  const catalog = JSON.parse(await readFile(path.join(mediaRoot, 'catalog.json'), 'utf8'));
  const files = new Map();
  async function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (value.path && value.hash) { files.set(value.path, await readFile(path.join(mediaRoot, value.path), 'utf8')); return; }
    await Promise.all(Object.values(value).map(visit));
  }
  await visit(catalog.product_config);
  const products = await projectMediaCatalog({ catalog, files }, { language: 'en' });
  assert.ok(products.length);
  for (const product of products) {
    assert.ok(product.books.length);
    assert.ok(product.books.every((book) => book.experiences.length));
    assert.ok(product.books.some((book) => book.id === product.defaultExperience.bookId && book.experiences.some((experience) => experience.id === product.defaultExperience.experienceId)));
  }
});

test('a disabled Gita Yoga association is omitted while other Gita experiences remain', async () => {
  const mediaRoot = process.env.MYGITA_MEDIA_ROOT || path.resolve(import.meta.dirname, '../../../../media');
  const catalog = JSON.parse(await readFile(path.join(mediaRoot, 'catalog.json'), 'utf8'));
  const files = new Map();
  const ref = catalog.product_config.schema_version === 2 ? catalog.product_config.product_book_experiences : catalog.product_config.book_experiences;
  async function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (value.path && value.hash) {
      let text = await readFile(path.join(mediaRoot, value.path), 'utf8');
      if (value.path === ref.path) {
        text = catalog.product_config.schema_version === 2
          ? text.replace('bhagavad-gita#bhagavad-gita#gita-yoga#false', 'bhagavad-gita#bhagavad-gita#gita-yoga#true')
          : text.replace('bhagavad-gita#gita-yoga#player-2#false#', 'bhagavad-gita#gita-yoga#player-2#true#');
        const before = text;
        text = catalog.product_config.schema_version === 2
          ? text.replace('bhagavad-gita#bhagavad-gita#gita-yoga#true', 'bhagavad-gita#bhagavad-gita#gita-yoga#false')
          : text.replace('bhagavad-gita#gita-yoga#player-2#true#', 'bhagavad-gita#gita-yoga#player-2#false#');
        assert.notEqual(text, before);
        value.hash = createHash('sha256').update(text).digest('hex');
      }
      files.set(value.path, text); return;
    }
    await Promise.all(Object.values(value).map(visit));
  }
  await visit(catalog.product_config);
  const products = await projectMediaCatalog({ catalog, files }, { language: 'en' });
  const gita = products.find((entry) => entry.id === 'bhagavad-gita');
  const book = gita.books.find((entry) => entry.id === 'bhagavad-gita');
  assert.ok(book.experiences.length);
  assert.ok(!book.experiences.some((entry) => entry.id === 'gita-yoga'));
  assert.notEqual(gita.defaultExperience.experienceId, 'gita-yoga');
});

test('reader projection agrees with the shared Kit resolver for each product and book', async () => {
  const { resolveProductAvailability } = await import('../../js/content-kit.js');
  const mediaRoot = process.env.MYGITA_MEDIA_ROOT || path.resolve(import.meta.dirname, '../../../../media');
  const catalog = JSON.parse(await readFile(path.join(mediaRoot, 'catalog.json'), 'utf8'));
  const files = new Map();
  async function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (value.path && value.hash) { files.set(value.path, await readFile(path.join(mediaRoot, value.path), 'utf8')); return; }
    await Promise.all(Object.values(value).map(visit));
  }
  await visit(catalog.product_config);
  const products = await projectMediaCatalog({ catalog, files });
  for (const product of products) {
    const state = await resolveProductAvailability({ catalog, readText: async (name) => files.get(name) }, { productId: product.id });
    assert.deepEqual(product.defaultExperience, state.resolved.default);
    assert.deepEqual(product.books.map((book) => book.id), state.books.filter((book) => book.available).map((book) => book.bookId));
    for (const book of product.books) assert.deepEqual(book.experiences.map((entry) => entry.id), state.books.find((entry) => entry.bookId === book.id).experiences.filter((entry) => entry.available).map((entry) => entry.experienceId));
  }
});

test('Home choices keep books separate and use Media names and availability', async () => {
  const { materializeMediaProducts } = await import('../../js/stage-b-catalog.js');
  const catalog = await projectMediaCatalog(await snapshot(), { language: 'kn' });
  const existing = [{ id: 'sukta', config: { schemaVersion: 1, id: 'sukta', experiences: [{ id: 'sukta-chant', renderer: 'player-4', label: 'Old name' }] } }];
  const result = materializeMediaProducts(catalog, existing, { language: 'kn' });
  assert.equal(result[0].metadata.kn.name, 'ಸೂಕ್ತಗಳು');
  assert.equal(result[0].books[0].name, 'ಗಣೇಶ ಅಥರ್ವಶೀರ್ಷ');
  assert.equal(result[0].config.experiences[0].bookId, 'ganesha-atharva');
  assert.equal(result[0].config.experiences[0].label, 'Sukta Chant');
});

test('a Media experience can load without product-owned experience files', async () => {
  const { loadMediaBookExperience } = await import('../../js/media-experience-adapter.js');
  const root = process.env.MYGITA_MEDIA_ROOT || path.resolve(import.meta.dirname, '../../../../media');
  const source = {
    async loadBook(id) { return JSON.parse(await readFile(path.join(root, 'book', id, 'manifest.json'), 'utf8')); },
    async readText(name) { return readFile(path.join(root, name), 'utf8'); },
    async resolveMedia(name) { return `https://media.example/${name}`; }
  };
  const dataset = await loadMediaBookExperience('gita-yoga', { bookId: 'bhagavad-gita', mediaSource: source,
    productText: async () => { throw new Error('No app-owned product files'); } });
  assert.ok(dataset.rows.length);
  assert.equal(dataset.contentSource.bookId, 'bhagavad-gita');
});

test('a verse-only Media experience does not require audio or image resources', async () => {
  const { loadMediaBookExperience } = await import('../../js/media-experience-adapter.js');
  const root = process.env.MYGITA_MEDIA_ROOT || path.resolve(import.meta.dirname, '../../../../media');
  const manifest = JSON.parse(await readFile(path.join(root, 'book/bhagavad-gita/manifest.json'), 'utf8'));
  const declaration = manifest.experiences.find((entry) => entry.id === 'gita-yoga');
  const config = JSON.parse(await readFile(path.join(root, declaration.configuration), 'utf8'));
  delete config.resources.audio; delete config.resources.images;
  delete config.bindings['primary-audio']; delete config.bindings['chapter-icon'];
  const text = JSON.stringify(config);
  manifest.files.find((entry) => entry.path === declaration.configuration).hash = createHash('sha256').update(text).digest('hex');
  const source = { async loadBook() { return manifest; }, async readText(name) { return name === declaration.configuration ? text : readFile(path.join(root, name), 'utf8'); }, async resolveMedia(name) { return `https://media.example/${name}`; } };
  const dataset = await loadMediaBookExperience('gita-yoga', { bookId: 'bhagavad-gita', mediaSource: source, productText: async () => { throw new Error('No app-owned product files'); } });
  assert.ok(dataset.rows.length);
});

test('a new Media experience ID loads without an app product entry', async () => {
  const { loadMediaBookExperience } = await import('../../js/media-experience-adapter.js');
  const root = process.env.MYGITA_MEDIA_ROOT || path.resolve(import.meta.dirname, '../../../../media');
  const manifest = JSON.parse(await readFile(path.join(root, 'book/bhagavad-gita/manifest.json'), 'utf8'));
  const old = manifest.experiences.find((entry) => entry.id === 'gita-yoga');
  const config = JSON.parse(await readFile(path.join(root, old.configuration), 'utf8'));
  config.id = 'new-reader';
  const text = JSON.stringify(config), configPath = 'book/bhagavad-gita/experience/new-reader/configuration.json';
  manifest.experiences.push({ id: config.id, configuration: configPath });
  manifest.files.push({ path: configPath, hash: createHash('sha256').update(text).digest('hex') });
  const source = { async loadBook() { return manifest; }, async readText(name) { return name === configPath ? text : readFile(path.join(root, name), 'utf8'); }, async resolveMedia(name) { return `https://media.example/${name}`; } };
  const data = await loadMediaBookExperience(config.id, { bookId: 'bhagavad-gita', mediaSource: source, productText: async () => { throw new Error('No app-owned product files'); } });
  assert.ok(data.rows.length); assert.equal(data.experience.id, config.id);
});

test('a Media-only product uses a generic player template without an app product entry', async () => {
  const { materializeMediaProducts } = await import('../../js/stage-b-catalog.js');
  const graph = [{ id:'new-product', name:'New product', shortName:'New', description:'', languages:{source:'sa',defaultContent:'en',content:['en']}, defaultExperience:{bookId:'new-book',experienceId:'new-reader'}, journeyExperience:{bookId:'new-book',experienceId:'new-reader'}, books:[{id:'new-book',name:'New book',experiences:[{id:'new-reader',label:'New reader',renderer:'player-4',supported:true}]}] }];
  const existing = [{id:'old-product',config:{schemaVersion:1,id:'old-product',experiences:[{id:'old-reader',renderer:'player-4',panels:[{id:'source',binding:'source',fields:['shloka']}]}]}}];
  const [product] = materializeMediaProducts(graph, existing);
  assert.equal(product.id, 'new-product'); assert.equal(product.config.experiences[0].id, 'new-reader');
  assert.equal(product.config.experiences[0].renderer, 'player-4'); assert.equal(product.config.experiences[0].bookId, 'new-book');
});
