import test from 'node:test';
import assert from 'node:assert/strict';
import * as kit from '../../js/content-kit.js';

test('Stage B declares the product/book/experience v2 inventory contract', () => {
  const contract = kit.describe().contracts['platform-product-book-experiences'];
  assert.ok(contract, 'the v2 association inventory contract is required');
  const file = { path: 'registry/product-book-experiences.csv', contract: 'platform-product-book-experiences' };
  assert.deepEqual(kit.checkFile(file, 'product_id#book_id#experience_id#enabled\np#b#x#true\n'), []);
});

test('Stage B exposes one asynchronous availability resolver and shared template capabilities', async () => {
  assert.equal(typeof kit.resolveProductAvailability, 'function', 'the app and Admin require a shared resolver');
  assert.ok(Array.isArray(kit.SUPPORTED_PLAYER_TEMPLATES), 'the supported template list must be exported by the Kit');
  const value = kit.resolveProductAvailability({ catalog: {} }, { productId: 'missing', supportedTemplates: kit.SUPPORTED_PLAYER_TEMPLATES });
  assert.equal(typeof value?.then, 'function', 'resolution is asynchronous');
  await assert.rejects(value);
});

test('Stage B exposes product and association mutation planners', () => {
  for (const name of ['planProductMutation', 'planProductBookMutation', 'planProductBookExperienceMutation', 'planBookExperienceMutation']) {
    assert.equal(typeof kit[name], 'function', `${name} is required`);
  }
});

test('Stage B experience card policy accepts JPEG and rejects files above 250 KB', () => {
  const limits = kit.describe().mediaFileSizeLimits;
  assert.ok(limits['experience-card'], 'experience cards require a shared size policy');
  const maximum = limits['experience-card'].maxBytes;
  assert.equal(maximum, 256000, '250 KiB is 256,000 bytes');
  assert.equal(kit.checkMediaFileSize({ use: 'experience-card', mimeType: 'image/jpeg', sizeBytes: maximum }).ok, true);
  assert.deepEqual(kit.checkMediaFileSize({ use: 'experience-card', mimeType: 'image/jpeg', sizeBytes: maximum + 1 }).code, 'file_too_large');
});

async function v2Fixture({ productEnabled = true, bookEnabled = true, experienceEnabled = true, template = 'player-4' } = {}) {
  const { createHash } = await import('node:crypto');
  const texts = {
    'registry/products.csv': `product_id#enabled#order#source_language#default_content_language#content_languages#default_book_id#default_experience_id#journey_book_id#journey_experience_id\np#${productEnabled}#1#sa#en#sa,en#b#x#b#x\n`,
    'registry/product-books.csv': `product_id#book_id#enabled#order\np#b#${bookEnabled}#1\n`,
    'registry/book-experiences.csv': `book_id#experience_id#template_id#order#card_image_url\nb#x#${template}#1#\n`,
    'registry/product-book-experiences.csv': `product_id#book_id#experience_id#enabled\np#b#x#${experienceEnabled}\n`
  };
  const ref = (path) => ({ path, hash: createHash('sha256').update(texts[path]).digest('hex') });
  return { catalog: { product_config: { schema_version: 2, products: ref('registry/products.csv'), product_books: ref('registry/product-books.csv'), book_experiences: ref('registry/book-experiences.csv'), product_book_experiences: ref('registry/product-book-experiences.csv'), card_image_hashes: {} } }, readText: async (path) => texts[path] };
}

test('Stage B resolver distinguishes disabled associations from unsupported templates', async () => {
  assert.equal(typeof kit.resolveProductAvailability, 'function');
  const disabled = await kit.resolveProductAvailability(await v2Fixture({ experienceEnabled: false }), { productId: 'p', supportedTemplates: ['player-4'] });
  assert.equal(disabled.books[0].experiences[0].available, false);
  assert.ok(disabled.books[0].experiences[0].reason.includes('experience_disabled'));
  assert.equal(disabled.resolved.default, null);
  const unsupported = await kit.resolveProductAvailability(await v2Fixture({ template: 'player-future' }), { productId: 'p', supportedTemplates: ['player-4'] });
  assert.equal(unsupported.books[0].experiences[0].available, true);
  assert.equal(unsupported.books[0].experiences[0].supported, false);
  assert.ok(unsupported.books[0].experiences[0].reason.includes('unsupported_template'));
});

test('Stage B v2-only association plans reject v1 without writes', async () => {
  assert.equal(typeof kit.planProductBookExperienceMutation, 'function');
  const legacy = { catalog: { product_config: { schema_version: 1 } } };
  await assert.rejects(kit.planProductBookExperienceMutation(legacy, { product_id: 'p', book_id: 'b', experience_id: 'x', values: { enabled: false } }, { hashText: async () => 'hash' }), { code: 'requires_product_config_v2' });
});

test('Stage B registry accepts disabled configured defaults without rewriting the rows', async () => {
  const { validateStageARegistries } = await import('../../js/stage-a-registry.js');
  const { createHash } = await import('node:crypto');
  const texts = {
    'registry/products.csv': 'product_id#enabled#order#source_language#default_content_language#content_languages#default_book_id#default_experience_id#journey_book_id#journey_experience_id\np#true#1#sa#en#sa,en#b#x#b#x\n',
    'registry/product-books.csv': 'product_id#book_id#enabled#order\np#b#true#1\n',
    'registry/book-experiences.csv': 'book_id#experience_id#template_id#order#card_image_url\nb#x#player-4#1#\n',
    'registry/product-book-experiences.csv': 'product_id#book_id#experience_id#enabled\np#b#x#false\n',
    'registry/products_en.csv': 'product_id#name#short_name#description\np#Product##\n',
    'registry/books_en.csv': 'book_id#name#short_name#description\nb#Book##\n',
    'registry/experiences_en.csv': 'book_id#experience_id#name#kicker#note#description#features\nb#x#Experience####\n'
  };
  const ref = (path) => ({ path, hash: createHash('sha256').update(texts[path]).digest('hex') });
  const config = { schema_version: 2, products: ref('registry/products.csv'), product_books: ref('registry/product-books.csv'), book_experiences: ref('registry/book-experiences.csv'), product_book_experiences: ref('registry/product-book-experiences.csv'), product_names: { en: ref('registry/products_en.csv') }, book_names: { en: ref('registry/books_en.csv') }, experience_names: { en: ref('registry/experiences_en.csv') }, card_image_hashes: {} };
  const result = validateStageARegistries({ catalog: { product_config: config, books: [{ book_id: 'b' }] }, files: new Map(Object.entries(texts)) });
  assert.deepEqual(result.blocking, []);
  assert.ok(result.warnings.some((problem) => problem.code === 'empty_product'));
  assert.match(texts['registry/products.csv'], /#b#x#b#x/);
});

test('Stage B listMediaExperiences filters by the product-specific association', async () => {
  const { createHash } = await import('node:crypto');
  const media = await v2Fixture({ experienceEnabled: false });
  const originals = media.readText;
  const names = {
    'registry/books_en.csv': 'book_id#name#short_name#description\nb#Book##\n',
    'registry/experiences_en.csv': 'book_id#experience_id#name#kicker#note#description#features\nb#x#Experience####\n'
  };
  const ref = (path) => ({ path, hash: createHash('sha256').update(names[path]).digest('hex') });
  media.catalog.product_config.book_names = { en: ref('registry/books_en.csv') };
  media.catalog.product_config.experience_names = { en: ref('registry/experiences_en.csv') };
  media.readText = async (path) => names[path] ?? originals(path);
  assert.deepEqual(await kit.listMediaExperiences(media, { productId: 'p', bookId: 'b' }), []);
  const all = await kit.listMediaExperiences(media, { productId: 'p', bookId: 'b', includeDisabled: true });
  assert.equal(all.length, 1);
  assert.equal(all[0].available, false);
});

test('Stage B public validation reports the enabled empty product warning', async () => {
  const media = await v2Fixture({ experienceEnabled: false });
  media.fileIndex = new Map(Object.entries(media.catalog.product_config).filter(([key, ref]) => key !== 'schema_version' && ref?.path).map(([key, ref]) => [ref.path, { path: ref.path, hash: ref.hash, contract: ({ products: 'platform-products', product_books: 'platform-product-books', book_experiences: 'platform-book-experiences', product_book_experiences: 'platform-product-book-experiences' })[key] }]));
  media.registries = { languages: { rows: [{ language_id: 'sa' }, { language_id: 'en' }] } };
  media.books = [];
  media.catalog.books = [{ book_id: 'b' }];
  const result = await kit.validateProductConfiguration(media);
  assert.ok(result.warnings.some((problem) => problem.code === 'empty_product'));
});

test('Stage B treats a missing product/book/experience row as not offered', async () => {
  const { createHash } = await import('node:crypto');
  const media = await v2Fixture();
  const originals = media.readText;
  const path = 'registry/product-book-experiences.csv';
  const empty = 'product_id#book_id#experience_id#enabled\n';
  media.catalog.product_config.product_book_experiences.hash = createHash('sha256').update(empty).digest('hex');
  media.readText = async (requested) => requested === path ? empty : originals(requested);
  const result = await kit.resolveProductAvailability(media, { productId: 'p', supportedTemplates: ['player-4'] });
  assert.equal(result.books[0].experiences[0].enabled, null);
  assert.equal(result.books[0].experiences[0].available, false);
  assert.ok(result.books[0].experiences[0].reason.includes('not_offered'));
  assert.equal(result.resolved.default, null);
});

async function editableV2Fixture() {
  const { createHash } = await import('node:crypto');
  const hashText = async (text) => createHash('sha256').update(text).digest('hex');
  const content = {
    'registry/products.csv': 'product_id#enabled#order#source_language#default_content_language#content_languages#default_book_id#default_experience_id#journey_book_id#journey_experience_id\np#true#1#sa#en#sa,en#b#x#b#x\nq#true#2#sa#en#sa,en#b#x#b#x\n',
    'registry/product-books.csv': 'product_id#book_id#enabled#order\np#b#true#1\nq#b#true#1\n',
    'registry/book-experiences.csv': 'book_id#experience_id#template_id#order#card_image_url\nb#x#player-4#1#\nb#y#player-4#2#\n',
    'registry/product-book-experiences.csv': 'product_id#book_id#experience_id#enabled\np#b#x#true\np#b#y#true\nq#b#x#true\nq#b#y#true\n',
    'registry/products_en.csv': 'product_id#name#short_name#description\np#Product##\nq#Other##\n',
    'registry/books_en.csv': 'book_id#name#short_name#description\nb#Book##\n',
    'registry/experiences_en.csv': 'book_id#experience_id#name#kicker#note#description#features\nb#x#Experience####\nb#y#Other####\n'
  };
  const contracts = { products: 'platform-products', product_books: 'platform-product-books', book_experiences: 'platform-book-experiences', product_book_experiences: 'platform-product-book-experiences', product_names: 'platform-product-names', book_names: 'platform-book-names', experience_names: 'platform-experience-names' };
  const paths = { products: 'registry/products.csv', product_books: 'registry/product-books.csv', book_experiences: 'registry/book-experiences.csv', product_book_experiences: 'registry/product-book-experiences.csv', product_names: 'registry/products_en.csv', book_names: 'registry/books_en.csv', experience_names: 'registry/experiences_en.csv' };
  const config = { schema_version: 2, card_image_hashes: {} }; const index = new Map();
  for (const [group, path] of Object.entries(paths)) {
    const hash = await hashText(content[path]); const reference = { path, hash };
    config[group] = group.endsWith('_names') ? { en: reference } : reference;
    index.set(path, { path, contract: contracts[group], hash, inventory: 'files.json', mime_type: 'text/csv' });
  }
  const catalog = { product_config: config, books: [{ book_id: 'b' }], mounts: [{ mount_id: 'primary' }] };
  return { media: { catalog, catalogFile: { path: 'catalog.json' }, inventoryParts: [{ path: 'files.json' }], fileIndex: index, books: [], registries: { languages: { rows: [{ language_id: 'en' }, { language_id: 'sa' }] } }, readText: async (path) => content[path] }, hashText, content };
}

test('Stage B product plan chain retains original preconditions and binary image metadata', async () => {
  const { media, hashText } = await editableV2Fixture();
  for (const name of ['planProductMutation', 'planProductBookExperienceMutation', 'planBookExperienceMutation']) assert.equal(typeof kit[name], 'function');
  const options = { hashText };
  const name = await kit.planLocalizedMetadataMutation(media, { entity: 'product', product_id: 'p', language: 'en', values: { name: 'Renamed' } }, options);
  const firstHash = name.writes.find((write) => write.path === 'registry/products_en.csv').precondition.hash;
  const moved = await kit.planProductMutation(kit.mutationSnapshot(media, name), { product_id: 'p', operation: 'move', position: 2 }, options);
  const disabled = await kit.planProductBookExperienceMutation(kit.mutationSnapshot(media, moved), { product_id: 'p', book_id: 'b', experience_id: 'y', values: { enabled: false } }, options);
  const image = await kit.planBookExperienceMutation(kit.mutationSnapshot(media, disabled), { book_id: 'b', experience_id: 'x', image: { path: 'image/b/experience-card/card.webp', mime_type: 'image/webp', size: 20, hash: 'a'.repeat(64) } }, options);
  const last = await kit.planLocalizedMetadataMutation(kit.mutationSnapshot(media, image), { entity: 'product', product_id: 'p', language: 'en', values: { description: 'Updated description' } }, options);
  assert.equal(last.writes.find((write) => write.path === 'registry/products_en.csv').precondition.hash, firstHash);
  assert.match(last.writes.find((write) => write.path === 'registry/products_en.csv').text, /Renamed.*Updated description/);
  assert.ok(last.writes.some((write) => write.path === 'registry/products.csv'));
  assert.ok(last.writes.some((write) => write.path === 'registry/product-book-experiences.csv'));
  assert.equal(last.assets[0].path, 'image/b/experience-card/card.webp');
  assert.ok(last.publishOrder.indexOf('asset') < last.publishOrder.indexOf('registry'));
  const snapshot = kit.mutationSnapshot(media, last);
  assert.equal(snapshot.catalog.product_config.card_image_hashes['image/b/experience-card/card.webp'], 'a'.repeat(64));
  assert.equal(snapshot.fileIndex.get('image/b/experience-card/card.webp').contract, 'asset');
});

test('Stage B rejects blank English names and half default pairs', async () => {
  const { media, hashText } = await editableV2Fixture();
  await assert.rejects(kit.planLocalizedMetadataMutation(media, { entity: 'product', product_id: 'p', language: 'en', values: { name: ' ' } }, { hashText }), { code: 'invalid_field' });
  assert.equal(typeof kit.planProductMutation, 'function');
  await assert.rejects(kit.planProductMutation(media, { product_id: 'p', values: { default_book_id: 'b', default_experience_id: '' } }, { hashText }), { code: 'invalid_field' });
});

test('Stage B validates card hashes, inventory metadata, and supported image size', async () => {
  const { media, hashText, content } = await editableV2Fixture();
  const path = 'image/b/experience-card/card.webp';
  content['registry/book-experiences.csv'] = content['registry/book-experiences.csv'].replace('b#x#player-4#1#\n', `b#x#player-4#1#${path}\n`);
  const ref = media.catalog.product_config.book_experiences;
  ref.hash = await hashText(content[ref.path]);
  media.fileIndex.set(ref.path, { ...media.fileIndex.get(ref.path), hash: ref.hash });
  media.catalog.product_config.card_image_hashes[path] = 'b'.repeat(64);
  media.fileIndex.set(path, { path, contract: 'asset', hash: 'c'.repeat(64), mime_type: 'image/webp', size: 256001, inventory: 'files.json' });
  const result = await kit.validateProductConfiguration(media);
  assert.ok(result.blocking.some((item) => item.path === path && /hash/i.test(item.message)), 'mismatched image hash is blocking');
  assert.ok(result.blocking.some((item) => item.path === path && /size|exceeds/i.test(item.message)), 'oversized image is blocking');
});

test('Stage B resolving a missing product association cannot open its experience', async () => {
  const { media, hashText, content } = await editableV2Fixture();
  const path = 'registry/product-book-experiences.csv';
  content[path] = content[path].replace('p#b#y#true\n', '');
  media.catalog.product_config.product_book_experiences.hash = await hashText(content[path]);
  await assert.rejects(kit.readMediaExperience(media, { productId: 'p', bookId: 'b', experienceId: 'y' }), { code: 'unknown_experience' });
});

test('Stage B v2 on-disk fixture opens and validates without problems', async () => {
  const { readFile } = await import('node:fs/promises');
  const { resolve, join } = await import('node:path');
  const root = resolve(import.meta.dirname, '../fixtures/stage-b-v2/media');
  const media = await kit.openMedia((path) => readFile(join(root, path), 'utf8'));
  const result = await kit.validateProductConfiguration(media, { capabilities: { templates: kit.SUPPORTED_PLAYER_TEMPLATES } });
  assert.deepEqual(result, { blocking: [], warnings: [] });
  const entries = await kit.listMediaExperiences(media, { productId: 'sukta', bookId: 'ganesha-atharva' });
  assert.deepEqual(entries.map((entry) => entry.experience_id), ['sukta-chant']);
});

test('Stage B checkSave accepts localized descriptions and rejects blank English names', async () => {
  const { readFile } = await import('node:fs/promises');
  const { resolve, join } = await import('node:path');
  const root = resolve(import.meta.dirname, '../fixtures/stage-b-v2/media');
  const media = await kit.openMedia((path) => readFile(join(root, path), 'utf8'));
  const ref = media.catalog.product_config.product_names.en; const file = media.fileIndex.get(ref.path);
  const original = await media.readText(ref.path);
  const rows = original.trimEnd().split('\n'); const columns = rows[1].split('#');
  const updated = [...columns]; updated[3] = 'Updated description';
  const valid = await kit.checkSave(media, file, rows[0] + '\n' + updated.join('#') + '\n');
  assert.deepEqual(valid.blocking, []);
  const blank = [...columns]; blank[1] = ' ';
  const invalid = await kit.checkSave(media, file, rows[0] + '\n' + blank.join('#') + '\n');
  assert.ok(invalid.blocking.some((entry) => /name/i.test(entry.message)));
});

test('Stage B same-path replacement leaves registry text unchanged and tracks binary precondition', async () => {
  const { media, hashText, content } = await editableV2Fixture();
  const path = 'image/b/experience-card/shared.webp'; const oldHash = 'b'.repeat(64);
  content['registry/book-experiences.csv'] = content['registry/book-experiences.csv'].replace('b#x#player-4#1#\n', `b#x#player-4#1#${path}\n`).replace('b#y#player-4#2#\n', `b#y#player-4#2#${path}\n`);
  const ref = media.catalog.product_config.book_experiences; ref.hash = await hashText(content[ref.path]);
  media.fileIndex.set(ref.path, { ...media.fileIndex.get(ref.path), hash: ref.hash });
  media.fileIndex.set(path, { path, contract: 'asset', hash: oldHash, mime_type: 'image/webp', size: 8, inventory: 'files.json' });
  media.catalog.product_config.card_image_hashes[path] = oldHash;
  const plan = await kit.planBookExperienceMutation(media, { book_id: 'b', experience_id: 'x', image: { path, mime_type: 'image/webp', size: 9, hash: 'c'.repeat(64) } }, { hashText });
  assert.equal(plan.writes.length, 0, 'same-path replacement does not rewrite CSV');
  assert.deepEqual(plan.assets[0].precondition, { hash: oldHash });
  assert.equal(kit.mutationSnapshot(media, plan).catalog.product_config.card_image_hashes[path], 'c'.repeat(64));
  const clearOne = await kit.planBookExperienceMutation(media, { book_id: 'b', experience_id: 'x', image: null }, { hashText });
  assert.equal(kit.mutationSnapshot(media, clearOne).catalog.product_config.card_image_hashes[path], oldHash, 'a shared reference retains its hash');
  const clearBoth = await kit.planBookExperienceMutation(kit.mutationSnapshot(media, clearOne), { book_id: 'b', experience_id: 'y', image: null }, { hashText });
  assert.equal(kit.mutationSnapshot(media, clearBoth).catalog.product_config.card_image_hashes[path], undefined);
});

test('Stage B publisher previews updated v2 inventory and hashed catalog after staged binary', async () => {
  const { readFile } = await import('node:fs/promises');
  const { resolve, join } = await import('node:path');
  const { createHash } = await import('node:crypto');
  const root = resolve(import.meta.dirname, '../fixtures/stage-b-v2/media');
  const read = (path) => readFile(join(root, path), 'utf8');
  const hashText = async (text) => createHash('sha256').update(text).digest('hex');
  const media = await kit.openMedia(read);
  const asset = { path: 'image/ganesha-atharva/experience-card/example.webp', mime_type: 'image/webp', size: 3, hash: await hashText('abc') };
  const plan = await kit.planBookExperienceMutation(media, { book_id: 'ganesha-atharva', experience_id: 'sukta-chant', image: asset }, { hashText });
  assert.deepEqual(plan.validation.blocking, []);
  const staged = kit.mutationSnapshot(media, plan);
  const output = await kit.publish(staged, { readText: staged.readText, hashOf: async (path, text) => text === null ? staged.fileIndex.get(path)?.hash || hashText(await staged.readText(path)) : hashText(text) });
  assert.deepEqual(output.problems.blocking, []);
  const inventoryWrite = output.writes.find((entry) => entry.path === 'files.json');
  assert.ok(inventoryWrite, 'inventory must be included in publication preview');
  const inventory = JSON.parse(inventoryWrite.text);
  assert.equal(inventory.files.find((entry) => entry.path === asset.path).hash, asset.hash);
  const catalog = JSON.parse(output.writes.find((entry) => entry.path === 'catalog.json').text);
  assert.equal(catalog.mounts[0].inventories[0].hash, await hashText(inventoryWrite.text));
  assert.equal(catalog.product_config.card_image_hashes[asset.path], asset.hash);
  const texts = new Map(output.writes.map((entry) => [entry.path, entry.text]));
  for (const entry of plan.writes) texts.set(entry.path, entry.text);
  const reopened = await kit.openMedia((path) => texts.has(path) ? Promise.resolve(texts.get(path)) : read(path));
  assert.deepEqual(reopened.problems, []);
  assert.ok(reopened.books.every((book) => book.manifest), 'published book manifest hashes agree with inventory');
  const checked = await kit.validateProductConfiguration(reopened);
  assert.deepEqual(checked.blocking, []);
});

test('Stage B clears a staged card asset when its final reference is removed', async () => {
  const { media, hashText } = await editableV2Fixture();
  const path = 'image/b/experience-card/card.webp';
  const first = await kit.planBookExperienceMutation(media, { book_id: 'b', experience_id: 'x', image: { path, mime_type: 'image/webp', size: 8, hash: 'a'.repeat(64) } }, { hashText });
  const second = await kit.planBookExperienceMutation(kit.mutationSnapshot(media, first), { book_id: 'b', experience_id: 'x', image: null }, { hashText });
  const result = kit.mutationSnapshot(media, second);
  assert.equal(second.assets.some((asset) => asset.path === path), false);
  assert.equal(result.catalog.product_config.card_image_hashes[path], undefined);
});

test('Stage B rejects changing just half a configured default pair', async () => {
  const { media, hashText } = await editableV2Fixture();
  await assert.rejects(kit.planProductMutation(media, { product_id: 'p', values: { default_book_id: 'b' } }, { hashText }), { code: 'invalid_field' });
});

test('Stage B root validation rejects malformed card hash maps and blank English names', async () => {
  const { readFile } = await import('node:fs/promises');
  const { resolve, join } = await import('node:path');
  const { validateStageARegistries } = await import('../../js/stage-a-registry.js');
  const root = resolve(import.meta.dirname, '../fixtures/stage-b-v2/media');
  const media = await kit.openMedia((path) => readFile(join(root, path), 'utf8'));
  const files = new Map();
  const visit = async (value) => { if (!value || typeof value !== 'object') return; if (value.path) { files.set(value.path, await media.readText(value.path)); return; } for (const child of Object.values(value)) await visit(child); };
  await visit(media.catalog.product_config);
  const invalidCatalog = structuredClone(media.catalog);
  invalidCatalog.product_config.card_image_hashes = { 'image/b/card.webp': 'not-a-hash' };
  const malformed = validateStageARegistries({ catalog: invalidCatalog, files });
  assert.ok(malformed.blocking.some((entry) => /hash/i.test(entry.message)));
  const ref = media.catalog.product_config.product_names.en;
  files.set(ref.path, files.get(ref.path).replace('sukta#Suktas', 'sukta#'));
  const blank = validateStageARegistries({ catalog: media.catalog, files });
  assert.ok(blank.blocking.some((entry) => /name/i.test(entry.message)));
});

test('Stage B root snapshot rejects card references without a content hash', async () => {
  const { readFile } = await import('node:fs/promises');
  const { resolve, join } = await import('node:path');
  const { validateStageARegistries } = await import('../../js/stage-a-registry.js');
  const root = resolve(import.meta.dirname, '../fixtures/stage-b-v2/media');
  const media = await kit.openMedia((path) => readFile(join(root, path), 'utf8'));
  const files = new Map();
  const visit = async (value) => { if (!value || typeof value !== 'object') return; if (value.path) { files.set(value.path, await media.readText(value.path)); return; } for (const child of Object.values(value)) await visit(child); };
  await visit(media.catalog.product_config);
  const path = media.catalog.product_config.book_experiences.path;
  files.set(path, files.get(path).replace('ganesha-atharva#sukta-chant#player-4#1#', 'ganesha-atharva#sukta-chant#player-4#1#image/ganesha-atharva/card.webp'));
  const result = validateStageARegistries({ catalog: media.catalog, files });
  assert.ok(result.blocking.some((entry) => /hash/i.test(entry.message)));
});

test('Stage B checkSave permits configured availability edits but not new entities', async () => {
  const { readFile } = await import('node:fs/promises');
  const { resolve, join } = await import('node:path');
  const root = resolve(import.meta.dirname, '../fixtures/stage-b-v2/media');
  const media = await kit.openMedia((path) => readFile(join(root, path), 'utf8'));
  const path = media.catalog.product_config.product_book_experiences.path;
  const file = media.fileIndex.get(path); const text = await media.readText(path);
  const changed = await kit.checkSave(media, file, text.replace('#true\n', '#false\n'));
  assert.deepEqual(changed.blocking, []);
  assert.ok(changed.pending.some((entry) => entry.code === 'empty_product'));
  const added = await kit.checkSave(media, file, text + 'sukta#ganesha-atharva#new#true\n');
  assert.ok(added.blocking.length);
});

test('Stage B enforces book experience headers according to product configuration version', async () => {
  const { createHash } = await import('node:crypto'); const media = await v2Fixture(); const original = media.readText;
  const path = 'registry/book-experiences.csv'; const oldHeader = 'book_id#experience_id#template_id#enabled#order\nb#x#player-4#true#1\n';
  media.catalog.product_config.book_experiences.hash = createHash('sha256').update(oldHeader).digest('hex');
  media.readText = async (requested) => requested === path ? oldHeader : original(requested);
  await assert.rejects(kit.resolveProductAvailability(media, { productId: 'p' }), { code: 'invalid_configuration' });
});

test('Stage B moves renumber siblings and disabling does not rewrite defaults or parent flags', async () => {
  const { media, hashText } = await editableV2Fixture();
  const moved = await kit.planBookExperienceMutation(media, { book_id: 'b', experience_id: 'y', operation: 'move', position: 1 }, { hashText });
  const text = moved.writes.find((write) => write.path === 'registry/book-experiences.csv').text;
  assert.match(text, /b#x#player-4#2#/);
  assert.match(text, /b#y#player-4#1#/);
  const disabled = await kit.planProductBookExperienceMutation(kit.mutationSnapshot(media, moved), { product_id: 'p', book_id: 'b', experience_id: 'x', values: { enabled: false } }, { hashText });
  assert.equal(disabled.writes.some((write) => write.path === 'registry/products.csv'), false);
  const snapshot = kit.mutationSnapshot(media, disabled);
  assert.match(await snapshot.readText('registry/products.csv'), /p#true#1#.*#b#x#b#x/);
  const resolved = await kit.resolveProductAvailability(snapshot, { productId: 'p' });
  assert.deepEqual(resolved.resolved.default, { bookId: 'b', experienceId: 'y' });
});

test('Stage B assigns a new card to the inventory of its image mount', async () => {
  const { media, hashText } = await editableV2Fixture();
  media.catalog.mounts = [{ mount_id: 'primary', prefixes: ['book/', 'registry/'], inventories: [{ path: 'files.json' }] }, { mount_id: 'pictures', prefixes: ['image/'], inventories: [{ path: 'pictures.json' }] }];
  media.inventoryParts = [{ path: 'files.json', mountId: 'primary' }, { path: 'pictures.json', mountId: 'pictures' }];
  const path = 'image/b/experience-card/card.webp';
  const plan = await kit.planBookExperienceMutation(media, { book_id: 'b', experience_id: 'x', image: { path, mime_type: 'image/webp', size: 3, hash: 'a'.repeat(64) } }, { hashText });
  assert.ok(plan.affected.inventories.includes('pictures.json'));
  const item = kit.mutationSnapshot(media, plan).fileIndex.get(path);
  assert.equal(item.mountId, 'pictures');
  assert.equal(item.inventory, 'pictures.json');
});

test('Stage B unoffered shared definitions remain valid and produce warnings', async () => {
  const { readFile } = await import('node:fs/promises');
  const { resolve, join } = await import('node:path');
  const { createHash } = await import('node:crypto');
  const root = resolve(import.meta.dirname, '../fixtures/stage-b-v2/media');
  const original = await kit.openMedia((path) => readFile(join(root, path), 'utf8'));
  const catalog = structuredClone(original.catalog); const index = new Map(original.fileIndex); const changed = new Map();
  const assoc = catalog.product_config.product_book_experiences; changed.set(assoc.path, 'product_id#book_id#experience_id#enabled\n');
  const products = catalog.product_config.products; const productText = await original.readText(products.path);
  changed.set(products.path, productText.replace('#ganesha-atharva#sukta-chant#ganesha-atharva#sukta-chant', '####'));
  for (const ref of [assoc, products]) { ref.hash = createHash('sha256').update(changed.get(ref.path)).digest('hex'); index.set(ref.path, { ...index.get(ref.path), hash: ref.hash }); }
  const media = { ...original, catalog, fileIndex: index, readText: (path) => changed.has(path) ? Promise.resolve(changed.get(path)) : original.readText(path) };
  const result = await kit.validateProductConfiguration(media);
  assert.deepEqual(result.blocking, []);
  assert.ok(result.warnings.some((warning) => warning.code === 'not_offered'));
  assert.ok(result.warnings.some((warning) => warning.code === 'empty_product'));
});

test('Stage B localized edits preserve affected image inventory in a multi-mount staged plan', async () => {
  const { media, hashText } = await editableV2Fixture();
  media.catalog.mounts = [{ mount_id: 'primary', prefixes: ['book/', 'registry/'], inventories: [{ path: 'files.json' }] }, { mount_id: 'pictures', prefixes: ['image/'], inventories: [{ path: 'pictures.json' }] }];
  media.inventoryParts = [{ path: 'files.json', mountId: 'primary' }, { path: 'pictures.json', mountId: 'pictures' }];
  const image = await kit.planBookExperienceMutation(media, { book_id: 'b', experience_id: 'x', image: { path: 'image/b/experience-card/card.webp', mime_type: 'image/webp', size: 3, hash: 'a'.repeat(64) } }, { hashText });
  const name = await kit.planLocalizedMetadataMutation(kit.mutationSnapshot(media, image), { entity: 'product', product_id: 'p', language: 'en', values: { name: 'Updated' } }, { hashText });
  assert.ok(name.affected.inventories.includes('files.json'));
  assert.ok(name.affected.inventories.includes('pictures.json'));
});

test('Stage B publisher blocks a staged asset whose actual bytes disagree with its planned hash', async () => {
  const { readFile } = await import('node:fs/promises'); const { resolve, join } = await import('node:path'); const { createHash } = await import('node:crypto');
  const root = resolve(import.meta.dirname, '../fixtures/stage-b-v2/media'); const media = await kit.openMedia((path) => readFile(join(root, path), 'utf8'));
  const hashText = async (text) => createHash('sha256').update(text).digest('hex');
  const path = 'image/ganesha-atharva/experience-card/bad.webp';
  const plan = await kit.planBookExperienceMutation(media, { book_id: 'ganesha-atharva', experience_id: 'sukta-chant', image: { path, mime_type: 'image/webp', size: 3, hash: 'a'.repeat(64) } }, { hashText });
  const staged = kit.mutationSnapshot(media, plan);
  const output = await kit.publish(staged, { readText: staged.readText, hashOf: async (name, text) => name === path ? 'b'.repeat(64) : text === null ? staged.fileIndex.get(name)?.hash || hashText(await staged.readText(name)) : hashText(text) });
  assert.ok(output.problems.blocking.some((entry) => entry.path === path && /hash/i.test(entry.message)));
});

test('Stage B v2 localized field descriptions expose all approved editable fields', async () => {
  const { readFile } = await import('node:fs/promises'); const { resolve, join } = await import('node:path');
  const root = resolve(import.meta.dirname, '../fixtures/stage-b-v2/media'); const media = await kit.openMedia((path) => readFile(join(root, path), 'utf8'));
  const path = media.catalog.product_config.experience_names.en.path; const file = media.fileIndex.get(path);
  const fields = kit.readItems(file, await media.readText(path)).fields;
  for (const name of ['name', 'kicker', 'note', 'description', 'features']) assert.equal(fields.find((field) => field.name === name)?.editable, true, name);
  assert.equal(fields.find((field) => field.name === 'book_id')?.editable, false);
});

test('Stage B root snapshot validates v2 registry hashes without fetching image bytes', async () => {
  const { readFile } = await import('node:fs/promises'); const { resolve, join } = await import('node:path');
  const { verifyStageAProductSnapshot } = await import('../../js/media-source.js');
  const root = resolve(import.meta.dirname, '../fixtures/stage-b-v2/media'); const media = await kit.openMedia((path) => readFile(join(root, path), 'utf8'));
  const catalog = structuredClone(media.catalog); const files = new Map();
  const visit = async (value) => { if (!value || typeof value !== 'object') return; if (value.path) { files.set(value.path, await media.readText(value.path)); return; } for (const child of Object.values(value)) await visit(child); };
  await visit(catalog.product_config);
  const snapshot = await verifyStageAProductSnapshot({ catalog, files });
  assert.equal(snapshot.catalog.product_config.schema_version, 2);
  assert.ok(![...files.keys()].some((path) => path.startsWith('image/')));
  const ref = catalog.product_config.product_book_experiences; files.set(ref.path, (files.get(ref.path) || '') + 'tampered');
  await assert.rejects(verifyStageAProductSnapshot({ catalog, files }), /hash/i);
});

test('Stage B resolver explains why enabled parent levels are hidden', async () => {
  const result = await kit.resolveProductAvailability(await v2Fixture({ experienceEnabled: false }), { productId: 'p', supportedTemplates: ['player-4'] });
  assert.equal(result.available, false);
  assert.ok(result.reason.includes('experience_disabled'));
  assert.equal(result.books[0].available, false);
  assert.ok(result.books[0].reason.includes('experience_disabled'));
});

test('Stage B requires and honors an explicit target when an image mount has multiple inventories', async () => {
  const { media, hashText } = await editableV2Fixture();
  media.catalog.mounts = [{ mount_id: 'primary', prefixes: ['book/', 'registry/'], inventories: [{ path: 'files.json' }] }, { mount_id: 'pictures', prefixes: ['image/'], inventories: [{ path: 'pictures-a.json' }, { path: 'pictures-b.json' }] }];
  media.inventoryParts = [{ path: 'files.json', mountId: 'primary' }, { path: 'pictures-a.json', mountId: 'pictures' }, { path: 'pictures-b.json', mountId: 'pictures' }];
  const path = 'image/b/experience-card/card.webp'; const base = { path, mime_type: 'image/webp', size: 3, hash: 'a'.repeat(64) };
  await assert.rejects(kit.planBookExperienceMutation(media, { book_id: 'b', experience_id: 'x', image: base }, { hashText }), { code: 'ambiguous_inventory' });
  const plan = await kit.planBookExperienceMutation(media, { book_id: 'b', experience_id: 'x', image: { ...base, inventory: 'pictures-b.json' } }, { hashText });
  assert.equal(kit.mutationSnapshot(media, plan).fileIndex.get(path).inventory, 'pictures-b.json');
  assert.ok(plan.affected.inventories.includes('pictures-b.json'));
  await assert.rejects(kit.planBookExperienceMutation(media, { book_id: 'b', experience_id: 'x', image: { ...base, inventory: 'files.json' } }, { hashText }), { code: 'invalid_inventory' });
});

test('Stage B card image registry field is described as a media path', async () => {
  const { readFile } = await import('node:fs/promises'); const { resolve, join } = await import('node:path');
  const root = resolve(import.meta.dirname, '../fixtures/stage-b-v2/media'); const media = await kit.openMedia((path) => readFile(join(root, path), 'utf8'));
  const path = media.catalog.product_config.book_experiences.path; const file = media.fileIndex.get(path);
  const field = kit.readItems(file, await media.readText(path)).fields.find((item) => item.name === 'card_image_url');
  assert.equal(field.type, 'media-path');
});

test('Stage B v1 read APIs expose resolved availability without changing the legacy files', async () => {
  const { createHash } = await import('node:crypto'); const media = await v2Fixture(); const original = media.readText;
  const bookPath = 'registry/book-experiences.csv'; const namesPath = 'registry/products_en.csv';
  const bookText = 'book_id#experience_id#template_id#enabled#order\nb#x#player-4#true#1\n';
  const namesText = 'product_id#name#short_name#description\np#Product##\n';
  const hash = (text) => createHash('sha256').update(text).digest('hex');
  media.catalog.product_config.schema_version = 1;
  delete media.catalog.product_config.product_book_experiences; delete media.catalog.product_config.card_image_hashes;
  media.catalog.product_config.book_experiences.hash = hash(bookText);
  media.catalog.product_config.product_names = { en: { path: namesPath, hash: hash(namesText) } };
  media.readText = (path) => path === bookPath ? Promise.resolve(bookText) : path === namesPath ? Promise.resolve(namesText) : original(path);
  const products = await kit.listMediaProducts(media);
  assert.equal(products[0].available, true);
  assert.deepEqual(products[0].resolved.default, { bookId: 'b', experienceId: 'x' });
  assert.equal(await media.readText(bookPath), bookText);
});

test('Stage B product book links retain the existing book_id and product_id fields', async () => {
  const { readFile } = await import('node:fs/promises'); const { resolve, join } = await import('node:path');
  const root = resolve(import.meta.dirname, '../fixtures/stage-b-v2/media'); const media = await kit.openMedia((path) => readFile(join(root, path), 'utf8'));
  const products = await kit.listMediaProducts(media);
  assert.equal(products[0].product_id, 'sukta');
  assert.equal(products[0].books[0].product_id, 'sukta');
  assert.equal(products[0].books[0].book_id, 'ganesha-atharva');
});

test('Stage B book results retain the existing nested experience fields', async () => {
  const { readFile } = await import('node:fs/promises'); const { resolve, join } = await import('node:path');
  const root = resolve(import.meta.dirname, '../fixtures/stage-b-v2/media'); const media = await kit.openMedia((path) => readFile(join(root, path), 'utf8'));
  const books = await kit.listMediaBooks(media, 'sukta');
  assert.equal(books[0].experiences[0].book_id, 'ganesha-atharva');
  assert.equal(books[0].experiences[0].experience_id, 'sukta-chant');
  assert.equal(books[0].experiences[0].template_id, 'player-4');
});

test('Stage B publication orders inventory paths by character order, like Media', async () => {
  const { readFile } = await import('node:fs/promises'); const { resolve, join } = await import('node:path'); const { createHash } = await import('node:crypto');
  const root = resolve(import.meta.dirname, '../fixtures/stage-b-v2/media'); const original = await kit.openMedia((path) => readFile(join(root, path), 'utf8'));
  const fileIndex = new Map(original.fileIndex); const prefix = 'book/ganesha-atharva/experience/sukta-chant/';
  for (const name of ['groups_en.csv', 'views.csv', 'groups.csv']) {
    const path = prefix + name; fileIndex.set(path, { path, contract: 'asset', hash: 'a'.repeat(64), size: 1, mime_type: 'text/csv', media_type: 'book', mountId: 'media', inventory: 'files.json' });
  }
  const media = { ...original, fileIndex }; const hashText = async (text) => createHash('sha256').update(text).digest('hex');
  const plan = await kit.planLocalizedMetadataMutation(media, { entity: 'product', product_id: 'sukta', language: 'en', values: { name: 'Suktas updated' } }, { hashText });
  const snapshot = kit.mutationSnapshot(media, plan);
  const output = await kit.publish(snapshot, { readText: snapshot.readText, hashOf: async (path, text) => text === null ? snapshot.fileIndex.get(path)?.hash || hashText(await snapshot.readText(path)) : hashText(text) });
  const inventory = JSON.parse(output.writes.find((entry) => entry.path === 'files.json').text);
  const selected = inventory.files.map((entry) => entry.path).filter((path) => path.startsWith(prefix) && /\/(?:groups(?:_en)?|views)\.csv$/.test(path)).map((path) => path.slice(prefix.length));
  assert.deepEqual(selected, ['groups.csv', 'groups_en.csv', 'views.csv']);
});
