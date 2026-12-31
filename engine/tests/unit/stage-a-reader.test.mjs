import test from 'node:test';
import assert from 'node:assert/strict';
import { readStageAProductConfiguration } from '../../js/stage-a-reader.js';

test('stage A reads after caller invokes it, retains app authority, and reuses a valid cache', async () => {
  const store = new Map();
  const storage = { getItem: (key) => store.get(key) || null, setItem: (key, value) => store.set(key, value) };
  const catalog = { product_config: { schema_version: 1 }, books: [] };
  const snapshot = { catalog, files: new Map([['registry/products.csv', 'content']]) };
  let shouldFail = false;
  const source = { label: 'media', async loadCatalog() { return catalog; }, async stageProductConfiguration() { if (shouldFail) throw new Error('offline'); return snapshot; } };
  const verifySnapshot = async ({ catalog: saved, files }) => { if (saved !== catalog && !saved.product_config) throw new Error('bad cache'); if (files.get('registry/products.csv') !== 'content') throw new Error('bad cache'); return { catalog: saved, files }; };
  const first = await readStageAProductConfiguration({ source, storage, cacheKey: 'test', verifySnapshot });
  assert.equal(first.status, 'fresh');
  assert.equal(first.readerAuthority, 'app');
  shouldFail = true;
  const second = await readStageAProductConfiguration({ source, storage, cacheKey: 'test', verifySnapshot });
  assert.equal(second.status, 'cached');
  store.set('test', '{}');
  const third = await readStageAProductConfiguration({ source, storage, cacheKey: 'test', verifySnapshot });
  assert.equal(third.status, 'app-fallback');
  assert.equal(third.readerAuthority, 'app');
});
test('old Media uses app configuration without a product-config request', async () => {
  let reads = 0;
  const source = { async loadCatalog() { return {}; }, async stageProductConfiguration() { reads++; } };
  const result = await readStageAProductConfiguration({ source, storage: null });
  assert.equal(result.status, 'legacy');
  assert.equal(reads, 0);
});

test('structural parity compares IDs and templates, not display names', async () => {
  const { compareStageAStructure } = await import('../../js/stage-a-reader.js');
  const config = { products: { path: 'registry/products.csv' }, product_books: { path: 'registry/books.csv' }, book_experiences: { path: 'registry/experiences.csv' } };
  const files = new Map([
    ['registry/products.csv', 'product_id#enabled#order#source_language#default_content_language#content_languages#default_book_id#default_experience_id#journey_book_id#journey_experience_id\ngita#true#1#sa#en#en#bg#chant#bg#chant\n'],
    ['registry/books.csv', 'product_id#book_id#enabled#order\ngita#bg#true#1\n'],
    ['registry/experiences.csv', 'book_id#experience_id#template_id#enabled#order\nbg#chant#player-4#true#1\n']
  ]);
  const products = [{ id: 'gita', order: 1, config: { name: 'Old name', languages: { source: 'sa', defaultContent: 'en', content: ['en'] }, defaultExperience: 'chant', journeyExperience: 'chant', experiences: [{ id: 'chant', bookId: 'bg', renderer: 'player-4' }] } }];
  const snapshot = { catalog: { product_config: config }, files };
  assert.deepEqual(compareStageAStructure(snapshot, products), []);
  products[0].config.experiences[0].renderer = 'player-1';
  assert.ok(compareStageAStructure(snapshot, products).some((item) => item.field === 'template_id'));
  products[0].config.experiences[0].renderer = 'player-4';
  products[0].config.defaultExperience = 'missing';
  assert.ok(compareStageAStructure(snapshot, products).some((item) => item.field === 'defaults'));
  products[0].config.defaultExperience = 'chant';
  files.set('registry/experiences.csv', files.get('registry/experiences.csv') + 'bg#extra#player-4#true#2\n');
  assert.ok(compareStageAStructure(snapshot, products).some((item) => item.field === 'experience_id'));
});

test('experience parity compares per-book resources and ignores names', async () => {
  const { createHash } = await import('node:crypto');
  const { compareStageAExperienceConfigurations } = await import('../../js/stage-a-reader.js');
  const productConfig = { id: 'chant', schemaVersion: 1, title: 'Old title', renderer: 'verse-chant', verseCollections: ['bg', 'other'], languages: ['sa', 'en'], bindings: {}, resources: {}, collectionResources: { bg: { sequence: 'book/bg/sequence.csv' } } };
  const text = JSON.stringify({ id: 'chant', schemaVersion: 1, verseCollection: 'bg', languages: ['sa', 'en'], bindings: {}, resources: { sequence: 'book/bg/sequence.csv' } });
  const path = 'book/bg/experience/chant/configuration.json'; const hash = createHash('sha256').update(text).digest('hex');
  const snapshot = { catalog: { product_config: { product_books: { path: 'registry/books.csv' }, book_experiences: { path: 'registry/experiences.csv' } } }, files: new Map([
    ['registry/books.csv', 'product_id#book_id#enabled#order\ngita#bg#true#1\n'],
    ['registry/experiences.csv', 'book_id#experience_id#template_id#enabled#order\nbg#chant#player-4#true#1\n']
  ]) };
  const products = [{ id: 'gita', config: { experiences: [{ id: 'chant', bookId: 'bg', renderer: 'player-4' }] }, productText: { 'data/experiences/chant/experience.json': JSON.stringify(productConfig) } }];
  const manifest = { book_id: 'bg', experiences: [{ id: 'chant', configuration: path }], files: [{ path, hash }] };
  const manifestPath = 'book/bg/manifest.json'; const manifestText = JSON.stringify(manifest); const manifestHash = createHash('sha256').update(manifestText).digest('hex');
  snapshot.catalog.books = [{ book_id: 'bg', manifest: manifestPath, manifest_hash: manifestHash }];
  let corruptManifest = false;
  const source = { async loadBook() { return manifest; }, async readText(requested) { return requested === manifestPath ? (corruptManifest ? '{}' : manifestText) : text; } };
  assert.deepEqual(await compareStageAExperienceConfigurations({ snapshot, products, source }), []);
  products[0].config.experiences[0].panels = [{ id: 'verse', binding: 'source', fields: ['shloka'], userSelectable: false, allowedLanguages: 'content' }];
  const panelConfig = JSON.parse(text); panelConfig.presentation = { panels: [{ id: 'verse', binding: 'source', fields: ['shloka'] }] };
  const panelText = JSON.stringify(panelConfig);
  const panelManifest = { ...manifest, files: [{ path, hash: createHash('sha256').update(panelText).digest('hex') }] };
  const panelManifestText = JSON.stringify(panelManifest);
  const panelSnapshot = { ...snapshot, catalog: { ...snapshot.catalog, books: [{ book_id: 'bg', manifest: manifestPath, manifest_hash: createHash('sha256').update(panelManifestText).digest('hex') }] } };
  const panelSource = { async loadBook() { return panelManifest; }, async readText(requested) { return requested === manifestPath ? panelManifestText : panelText; } };
  assert.deepEqual(await compareStageAExperienceConfigurations({ snapshot: panelSnapshot, products, source: panelSource }), []);
  panelSource.manifestTexts = new Map([['bg', panelManifestText]]);
  panelSource.readText = async (requested) => { if (requested === manifestPath) throw new Error('manifest fetched twice'); return panelText; };
  assert.deepEqual(await compareStageAExperienceConfigurations({ snapshot: panelSnapshot, products, source: panelSource, bookId: 'bg' }), []);
  assert.deepEqual(await compareStageAExperienceConfigurations({ snapshot: panelSnapshot, products, source: panelSource, bookId: 'other' }), []);
  delete products[0].config.experiences[0].panels;
  corruptManifest = true;
  assert.ok((await compareStageAExperienceConfigurations({ snapshot, products, source })).some((item) => item.field === 'configuration'));
  corruptManifest = false;
  const httpProducts = [{ ...products[0], productText: undefined }];
  assert.deepEqual(await compareStageAExperienceConfigurations({ snapshot, products: httpProducts, source, readAppText: async () => JSON.stringify(productConfig) }), []);
  products[0].productText['data/experiences/chant/experience.json'] = JSON.stringify({ ...productConfig, collectionResources: { bg: { sequence: 'book/bg/wrong.csv' } } });
  assert.ok((await compareStageAExperienceConfigurations({ snapshot, products, source })).some((item) => item.field === 'resources'));
});

test('an invalid experience configuration does not replace a cached valid snapshot', async () => {
  const store = new Map(); const storage = { getItem: (key) => store.get(key) || null, setItem: (key, value) => store.set(key, value) };
  const snapshot = { catalog: { product_config: { schema_version: 1 } }, files: new Map([['registry/name.csv', 'valid']]) };
  let bad = false;
  const source = { async loadCatalog() { return snapshot.catalog; }, async stageProductConfiguration() { return snapshot; } };
  const verifySnapshot = async (value) => value;
  const validateSnapshot = async () => { if (bad) throw new Error('invalid experience configuration'); };
  assert.equal((await readStageAProductConfiguration({ source, storage, cacheKey: 'k', verifySnapshot, validateSnapshot })).status, 'fresh');
  const saved = store.get('k'); bad = true;
  const result = await readStageAProductConfiguration({ source, storage, cacheKey: 'k', verifySnapshot, validateSnapshot });
  assert.equal(result.status, 'cached');
  assert.equal(store.get('k'), saved);
});

test('validated saved configuration can be restored before any network request', async () => {
  const { readCachedStageAProductConfiguration } = await import('../../js/stage-a-reader.js');
  let network = 0; let restored = null;
  const catalog = { product_config: { schema_version: 1 }, books: [] };
  const storage = { getItem: () => JSON.stringify({catalog, files:[['registry/products.csv','content']]}) };
  const source = { async loadCatalog() { network++; throw new Error('unexpected network'); }, restoreProductConfiguration(snapshot) { restored = snapshot; return true; } };
  const verifySnapshot = async ({catalog,files}) => ({catalog,files});
  const result = await readCachedStageAProductConfiguration({source,storage,cacheKey:'test',verifySnapshot});
  assert.equal(result.status,'cached'); assert.equal(network,0); assert.equal(restored.files.get('registry/products.csv'),'content');
});

test('local Media selections never restore a same-name saved remote snapshot', async () => {
  const { readCachedStageAProductConfiguration } = await import('../../js/stage-a-reader.js');
  let read = false;
  const storage = { getItem() { read=true; return '{}'; } };
  assert.equal(await readCachedStageAProductConfiguration({source:{label:'media'},storage}),null);
  assert.equal(read,false);
});

test('invalid saved snapshots are ignored before any catalog is restored', async () => {
  const { readCachedStageAProductConfiguration } = await import('../../js/stage-a-reader.js');
  let restored = false;
  const source = { restoreProductConfiguration() { restored=true; return true; } };
  const storage = { getItem:()=>JSON.stringify({catalog:{},files:[['x','bad']]}) };
  assert.equal(await readCachedStageAProductConfiguration({source,storage,verifySnapshot:async()=>{throw new Error('bad hash');}}),null);
  assert.equal(restored,false);
});
