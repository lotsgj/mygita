import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, checkFile, readItems } from '../../js/content-kit.js';

test('Stage A product configuration declares strict file contracts', () => {
  const cases = [
    ['platform-products', 'product_id#enabled#order#source_language#default_content_language#content_languages#default_book_id#default_experience_id#journey_book_id#journey_experience_id'],
    ['platform-product-books', 'product_id#book_id#enabled#order'],
    ['platform-book-experiences', 'book_id#experience_id#template_id#enabled#order'],
    ['platform-product-names', 'product_id#name#short_name#description'],
    ['platform-book-names', 'book_id#name#short_name#description'],
    ['platform-experience-names', 'book_id#experience_id#name#kicker#note#description#features']
  ];
  const contracts = describe().contracts;
  for (const [id, header] of cases) {
    assert.ok(contracts[id], id);
    const file = { path: `registry/${id}.csv`, contract: id };
    assert.equal(checkFile(file, `${header}\n`).length, 0, id);
    assert.ok(checkFile(file, `${header}#unknown\n`).length, id);
    assert.deepEqual(readItems(file, `${header}\n`).fields.map((f) => f.name), header.split('#'));
  }
  assert.ok(contracts['platform-experience-config']);
  assert.ok(checkFile({ path: 'book/bg/experience/chant/configuration.json', contract: 'platform-experience-config' }, '{\"unexpected\":true}').length);
});

test('Stage A registry reads preserve IDs, order, disabled rows and localized fallbacks', async () => {
  const kit = await import('../../js/content-kit.js');
  const texts = {
    'registry/products.csv': 'product_id#enabled#order#source_language#default_content_language#content_languages#default_book_id#default_experience_id#journey_book_id#journey_experience_id\ngita#true#1#sa#en#sa,en#bg#chant#bg#chant\n',
    'registry/product-books.csv': 'product_id#book_id#enabled#order\ngita#bg#true#1\n',
    'registry/book-experiences.csv': 'book_id#experience_id#template_id#enabled#order\nbg#chant#player-4#true#1\nbg#hidden#player-4#false#2\n',
    'registry/products_en.csv': 'product_id#name#short_name#description\ngita#Gitaverse##Description\n',
    'registry/products_kn.csv': 'product_id#name#short_name#description\ngita#ಗೀತೆ##\n',
    'registry/books_en.csv': 'book_id#name#short_name#description\nbg#Bhagavad Gita##\n',
    'registry/experiences_en.csv': 'book_id#experience_id#name#kicker#note#description#features\nbg#chant#Chant####\nbg#hidden#Hidden####\n'
  };
  const ref = (path) => ({ path, hash: createHash('sha256').update(texts[path]).digest('hex') });
  const media = { catalog: { product_config: { schema_version: 1, products: ref('registry/products.csv'), product_books: ref('registry/product-books.csv'), book_experiences: ref('registry/book-experiences.csv'), product_names: { en: ref('registry/products_en.csv'), kn: ref('registry/products_kn.csv') }, book_names: { en: ref('registry/books_en.csv') }, experience_names: { en: ref('registry/experiences_en.csv') } } }, readText: async (path) => texts[path] };
  const products = await kit.listMediaProducts(media, { language: 'kn' });
  assert.equal(products[0].product_id, 'gita');
  assert.equal(products[0].name, 'ಗೀತೆ');
  assert.equal(products[0].description, 'Description');
  const books = await kit.listMediaBooks(media, 'gita', { language: 'kn' });
  assert.equal(books[0].book_id, 'bg');
  assert.equal(books[0].name, 'Bhagavad Gita');
  const experiences = await kit.listMediaExperiences(media, { productId: 'gita', bookId: 'bg', language: 'kn' });
  assert.deepEqual(experiences.map((item) => item.experience_id), ['chant']);
  assert.equal(experiences[0].name, 'Chant');
  const all = await kit.listMediaExperiences(media, { productId: 'gita', bookId: 'bg', includeDisabled: true });
  assert.deepEqual(all.map((item) => item.experience_id), ['chant', 'hidden']);
  await assert.rejects(kit.listMediaBooks(media, 'missing'), { code: 'unknown_product' });
  await assert.rejects(kit.listMediaExperiences(media, { productId: 'gita', bookId: 'missing' }), { code: 'unknown_product_book' });
  const configPath = 'book/bg/experience/chant/configuration.json';
  texts[configPath] = JSON.stringify({ id: 'chant', schemaVersion: 1, verseCollection: 'bg', languages: ['sa', 'en'], bindings: {}, fallbacks: {}, resources: {} });
  const hash = createHash('sha256').update(texts[configPath]).digest('hex');
  media.books = [{ id: 'bg', manifest: { experiences: [{ id: 'chant', configuration: configPath }], files: [{ path: configPath, hash }] } }];
  media.fileIndex = new Map([[configPath, { path: configPath, hash, contract: 'platform-experience-config' }]]);
  const experience = await kit.readMediaExperience(media, { productId: 'gita', bookId: 'bg', experienceId: 'chant' });
  assert.equal(experience.configuration.verseCollection, 'bg');
  media.catalog.mounts = [];
  media.catalogFile = { path: 'catalog.json', contract: 'media-catalog' };
  media.inventoryParts = [];
  const hashText = async (text) => createHash('sha256').update(text).digest('hex');
  const first = await kit.planLocalizedMetadataMutation(media, { entity: 'product', language: 'en', product_id: 'gita', values: { name: 'First' } }, { hashText });
  const snapshot = kit.mutationSnapshot(media, first);
  const second = await kit.planLocalizedMetadataMutation(snapshot, { entity: 'product', language: 'en', product_id: 'gita', values: { short_name: 'Gita' } }, { hashText });
  assert.equal(second.writes.length, 1);
  assert.match(second.writes[0].text, /gita#First#Gita#Description/);
  assert.equal(second.writes[0].precondition.hash, first.writes[0].precondition.hash);
  assert.deepEqual(second.affected.book_manifests, []);
  assert.deepEqual(second.publishOrder, ['registry', 'inventory', 'catalog.json', 'media.ver']);
  assert.ok(Array.isArray(second.validation.blocking));
  await assert.rejects(kit.planLocalizedMetadataMutation(media, { entity: 'product', language: 'en', product_id: 'gita', values: { description: 'forbidden' } }, { hashText }));
  texts[configPath] = JSON.stringify({ id: 'chant', unknown: true });
  await assert.rejects(kit.readMediaExperience(media, { productId: 'gita', bookId: 'bg', experienceId: 'chant' }), { code: 'hash_mismatch' });
  const badHash = createHash('sha256').update(texts[configPath]).digest('hex');
  media.books[0].manifest.files[0].hash = badHash;
  media.fileIndex.set(configPath, { path: configPath, hash: badHash, contract: 'platform-experience-config' });
  await assert.rejects(kit.readMediaExperience(media, { productId: 'gita', bookId: 'bg', experienceId: 'chant' }), { code: 'invalid_configuration' });
  texts['registry/products_en.csv'] += 'tampered';
  await assert.rejects(kit.listMediaProducts(media), { code: 'hash_mismatch' });
});

test('Stage A validation accepts old Media and reports a malformed product declaration', async () => {
  const { validateProductConfiguration } = await import('../../js/content-kit.js');
  const old = await validateProductConfiguration({ catalog: {} });
  assert.deepEqual(old.blocking, []);
  const invalid = await validateProductConfiguration({ catalog: { product_config: { schema_version: 1, unexpected: true } } });
  assert.ok(invalid.blocking.length > 0);
  assert.equal(invalid.blocking[0].path, 'catalog.json');
});

function stageAValidationFixture() {
  const values = {
    'registry/products.csv': ['platform-products', 'product_id#enabled#order#source_language#default_content_language#content_languages#default_book_id#default_experience_id#journey_book_id#journey_experience_id\ngita#true#1#sa#en#sa,en#bg#chant#bg#chant\n'],
    'registry/product-books.csv': ['platform-product-books', 'product_id#book_id#enabled#order\ngita#bg#true#1\n'],
    'registry/book-experiences.csv': ['platform-book-experiences', 'book_id#experience_id#template_id#enabled#order\nbg#chant#player-4#true#1\n'],
    'registry/products_en.csv': ['platform-product-names', 'product_id#name#short_name#description\ngita#Gita##\n'],
    'registry/books_en.csv': ['platform-book-names', 'book_id#name#short_name#description\nbg#Bhagavad Gita##\n'],
    'registry/experiences_en.csv': ['platform-experience-names', 'book_id#experience_id#name#kicker#note#description#features\nbg#chant#Chant####\n'],
    'book/bg/experience/chant/configuration.json': ['platform-experience-config', JSON.stringify({ id: 'chant', schemaVersion: 1, verseCollection: 'bg', languages: ['sa', 'en'], bindings: {}, resources: {} })]
  };
  const refs = {};
  const fileIndex = new Map();
  const update = (path, text) => { values[path][1] = text; const hash = createHash('sha256').update(text).digest('hex'); refs[path] = { path, hash }; fileIndex.set(path, { path, hash, contract: values[path][0], inventory: 'files.json' }); };
  for (const [path, [, text]] of Object.entries(values)) update(path, text);
  const config = { schema_version: 1, products: refs['registry/products.csv'], product_books: refs['registry/product-books.csv'], book_experiences: refs['registry/book-experiences.csv'], product_names: { en: refs['registry/products_en.csv'] }, book_names: { en: refs['registry/books_en.csv'] }, experience_names: { en: refs['registry/experiences_en.csv'] } };
  const manifest = { experiences: [{ id: 'chant', configuration: 'book/bg/experience/chant/configuration.json' }], files: [{ ...refs['book/bg/experience/chant/configuration.json'] }] };
  const media = { catalog: { product_config: config, books: [{ book_id: 'bg' }] }, books: [{ id: 'bg', manifestPath: 'book/bg/manifest.json', manifest }], fileIndex, registries: { languages: { rows: [{ language_id: 'sa' }, { language_id: 'en' }] } }, readText: async (path) => values[path]?.[1] };
  return { media, values, refs, update, manifest };
}

test('Stage A validation checks inventory, required languages, configuration and reference parity', async () => {
  const { validateProductConfiguration } = await import('../../js/content-kit.js');
  const fixture = stageAValidationFixture();
  assert.deepEqual((await validateProductConfiguration(fixture.media)).blocking, []);
  fixture.media.fileIndex.delete('registry/books_en.csv');
  assert.ok((await validateProductConfiguration(fixture.media)).blocking.some((item) => item.path === 'registry/books_en.csv'));
  fixture.update('registry/books_en.csv', fixture.values['registry/books_en.csv'][1]);
  fixture.manifest.experiences = [];
  assert.ok((await validateProductConfiguration(fixture.media)).blocking.some((item) => item.message.includes('manifest')));
  fixture.manifest.experiences = [{ id: 'chant', configuration: 'book/bg/experience/chant/configuration.json' }];
  const configPath = 'book/bg/experience/chant/configuration.json';
  fixture.update(configPath, JSON.stringify({ id: 'chant', schemaVersion: 1, verseCollection: 'bg', languages: ['sa', 'xx'], bindings: {}, resources: {} }));
  fixture.manifest.files[0] = { ...fixture.refs[configPath] };
  assert.ok((await validateProductConfiguration(fixture.media)).blocking.some((item) => item.message.includes('language')));
});

test('publisher blocks invalid Stage A product configuration', async () => {
  const { publish } = await import('../../js/content-kit.js');
  const media = { catalog: { product_config: { schema_version: 1, unexpected: true }, mounts: [] }, books: [], problems: [] };
  const result = await publish(media, { readText: async () => JSON.stringify(media.catalog), hashOf: async () => 'a'.repeat(64) });
  assert.ok(result.problems.blocking.some((item) => item.path === 'catalog.json'));
});

test('Stage A validation rejects missing English rows and invalid content bindings', async () => {
  const { validateProductConfiguration } = await import('../../js/content-kit.js');
  const fixture = stageAValidationFixture();
  fixture.update('registry/books_en.csv', 'book_id#name#short_name#description\n');
  fixture.media.catalog.product_config.book_names.en = fixture.refs['registry/books_en.csv'];
  assert.ok((await validateProductConfiguration(fixture.media)).blocking.some((item) => item.path === 'registry/books_en.csv'));
  fixture.update('registry/books_en.csv', 'book_id#name#short_name#description\nbg#Gita##\n');
  fixture.media.catalog.product_config.book_names.en = fixture.refs['registry/books_en.csv'];
  fixture.manifest.collections = [];
  assert.ok((await validateProductConfiguration(fixture.media)).blocking.some((item) => item.field === 'verseCollection'));
});

test('multiple name plans validate a staged snapshot and retain original file preconditions', async () => {
  const kit = await import('../../js/content-kit.js');
  const fixture = stageAValidationFixture();
  fixture.media.catalog.mounts = [];
  fixture.media.catalogFile = { path: 'catalog.json', contract: 'media-catalog' };
  fixture.media.inventoryParts = [{ path: 'files.json' }];
  const hashText = async (text) => createHash('sha256').update(text).digest('hex');
  const first = await kit.planLocalizedMetadataMutation(fixture.media, { entity: 'product', language: 'en', product_id: 'gita', values: { name: 'First' } }, { hashText });
  assert.deepEqual(first.validation.blocking, []);
  const second = await kit.planLocalizedMetadataMutation(kit.mutationSnapshot(fixture.media, first), { entity: 'product', language: 'en', product_id: 'gita', values: { short_name: 'Second' } }, { hashText });
  assert.deepEqual(second.validation.blocking, []);
  assert.equal(second.writes[0].precondition.hash, first.writes[0].precondition.hash);
  const third = await kit.planLocalizedMetadataMutation(kit.mutationSnapshot(kit.mutationSnapshot(fixture.media, first), second), { entity: 'book', language: 'en', book_id: 'bg', values: { name: 'Book' } }, { hashText });
  assert.equal(third.writes.length, 2);
  assert.deepEqual(third.validation.blocking, []);
  assert.deepEqual(third.affected.book_manifests, []);
  assert.ok(third.affected.inventories.includes('files.json'));
});

test('publisher requires an explicit compatible minimum and never silently raises it', async () => {
  const { publish } = await import('../../js/content-kit.js');
  const base = { content_kit_version: '4.20261224-114818', mounts: [] };
  const run = async (catalog) => publish({ catalog, books: [], problems: [] }, { readText: async () => JSON.stringify(catalog), hashOf: async () => 'a'.repeat(64) });
  assert.ok((await run(base)).problems.blocking.some((item) => item.field === 'minimum_kit_version'));
  assert.ok((await run({ ...base, minimum_kit_version: '4.99999999-999999' })).problems.blocking.some((item) => item.field === 'minimum_kit_version'));
  const current = { ...base, minimum_kit_version: '4.20261224-114818' };
  const published = await run(current);
  assert.equal(published.problems.blocking.length, 0);
  assert.equal(JSON.parse(published.writes.find((entry) => entry.path === 'catalog.json').text).minimum_kit_version, current.minimum_kit_version);
});

test('checkSave enforces the Stage A name-only boundary and connected validation', async () => {
  const { checkSave } = await import('../../js/content-kit.js');
  const fixture = stageAValidationFixture();
  fixture.media.catalog.mounts = [];
  fixture.media.catalogFile = { path: 'catalog.json', contract: 'media-catalog' };
  fixture.media.inventoryParts = [{ path: 'files.json' }];
  const path = 'registry/products_en.csv'; const file = fixture.media.fileIndex.get(path);
  const original = fixture.values[path][1];
  const allowed = original.replace('gita#Gita##', 'gita#New name##');
  assert.deepEqual((await checkSave(fixture.media, file, allowed)).blocking, []);
  const forbidden = original.replace('gita#Gita##', 'gita#Gita##Changed description');
  assert.ok((await checkSave(fixture.media, file, forbidden)).blocking.length);
  const dangling = original.replace('gita#Gita##', 'missing#Gita##');
  assert.ok((await checkSave(fixture.media, file, dangling)).blocking.length);
});


test('unregistered authoring languages are rejected and readers get a fallback diagnostic', async () => {
  const { listMediaProducts, planLocalizedMetadataMutation } = await import('../../js/content-kit.js');
  const fixture = stageAValidationFixture();
  const products = await listMediaProducts(fixture.media, { language: 'zz' });
  assert.equal(products[0].name, 'Gita');
  assert.ok(products[0].diagnostics.some((entry) => entry.code === 'unknown_language'));
  fixture.media.catalog.product_config.product_names.zz = fixture.refs['registry/products_en.csv'];
  const hashText = async (text) => createHash('sha256').update(text).digest('hex');
  await assert.rejects(planLocalizedMetadataMutation(fixture.media, { entity: 'product', language: 'zz', product_id: 'gita', values: { name: 'Name' } }, { hashText }), { code: 'unknown_language' });
});

test('a registry validation problem is reported once', async () => {
  const { validateProductConfiguration } = await import('../../js/content-kit.js');
  const fixture = stageAValidationFixture();
  const path = 'registry/products.csv';
  fixture.update(path, fixture.values[path][1].replace('gita#true#', 'gita#invalid#'));
  fixture.media.catalog.product_config.products = fixture.refs[path];
  const report = await validateProductConfiguration(fixture.media);
  assert.equal(report.blocking.filter((item) => item.path === path && /enabled/i.test(item.message)).length, 1);
});
