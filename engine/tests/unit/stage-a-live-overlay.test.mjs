import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { openMedia, validateProductConfiguration, listMediaProducts, listMediaBooks, listMediaExperiences, readMediaExperience, planLocalizedMetadataMutation, mutationSnapshot, publish } from '../../js/content-kit.js';
import { STAGE_A_REGISTRY_HEADERS } from '../../js/stage-a-registry.js';
import { compareStageAStructure, compareStageAExperienceConfigurations } from '../../js/stage-a-reader.js';

const appRoot = process.env.S25_APP_ROOT || resolve(import.meta.dirname, '../../..');
const mediaRoot = process.env.MYGITA_MEDIA_ROOT || resolve(appRoot, '../media');
const hash = (text) => createHash('sha256').update(text).digest('hex');
const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const table = (fields, rows) => fields.join('#') + '\n' + rows.map((row) => fields.map((key) => row[key] ?? '').join('#')).join('\n') + '\n';

test('Stage A in-memory metadata overlay validates against every current Media book and experience', async () => {
  const catalog = await json(join(mediaRoot, 'catalog.json')); const inventoryPath = catalog.mounts[0].inventories[0].path;
  const inventory = await json(join(mediaRoot, inventoryPath));
  const productsRoot = join(appRoot, 'products');
  const registry = (await readFile(join(productsRoot, 'collection.csv'), 'utf8')).trim().split(/\r?\n/).slice(1).map((line) => { const [id, path, enabled, order] = line.split('#'); return { id, path, enabled, order }; }).filter((row) => row.enabled === 'true');
  const appProducts = []; const overlays = new Map(); const productRows = []; const links = []; const experiences = []; const configs = new Map(); const books = new Set();
  for (const product of registry) {
    const data = join(productsRoot, product.path, 'data'); const distribution = await json(join(data, 'distribution.json'));
    const appProduct = { id: product.id, order: Number(product.order), config: distribution, productText: {} }; appProducts.push(appProduct);
    const selected = (id) => distribution.experiences.find((entry) => entry.id === id);
    const selectedBook = (id) => { const item = selected(id); return item?.bookId || item?.bookIds?.[0] || ''; };
    productRows.push({ product_id: product.id, enabled: product.enabled, order: product.order, source_language: distribution.languages.source, default_content_language: distribution.languages.defaultContent, content_languages: distribution.languages.content.join(','), default_book_id: selectedBook(distribution.defaultExperience), default_experience_id: distribution.defaultExperience, journey_book_id: selectedBook(distribution.journeyExperience), journey_experience_id: distribution.journeyExperience });
    let bookOrder = 0;
    for (const summary of distribution.experiences) {
      const base = await json(join(data, 'experiences', summary.id, 'experience.json'));
      appProduct.productText[`data/experiences/${summary.id}/experience.json`] = JSON.stringify(base);
      for (const book of summary.bookIds?.length ? summary.bookIds : [summary.bookId].filter(Boolean)) {
        if (!links.some((entry) => entry.product_id === product.id && entry.book_id === book)) links.push({ product_id: product.id, book_id: book, enabled: 'true', order: String(++bookOrder) });
        books.add(book);
        if (experiences.some((entry) => entry.book_id === book && entry.experience_id === summary.id)) continue;
        const order = 1 + experiences.filter((entry) => entry.book_id === book).length;
        experiences.push({ book_id: book, experience_id: summary.id, template_id: summary.renderer, enabled: 'true', order: String(order) });
        const { title, renderer, verseCollections, collectionResources, ...rest } = base;
        const presentation = Object.fromEntries(['textAlignment', 'panels'].filter((key) => summary[key] !== undefined).map((key) => [key, summary[key]]));
        const normalized = { ...rest, verseCollection: verseCollections?.includes(book) ? book : base.verseCollection, resources: { ...(base.resources || {}), ...(collectionResources?.[book] || {}) }, ...(Object.keys(presentation).length ? { presentation } : {}) };
        const path = `book/${book}/experience/${summary.id}/configuration.json`; const text = JSON.stringify(normalized, null, 2) + '\n'; configs.set(path, text); overlays.set(path, text);
      }
    }
  }
  const specs = {
    products: ['registry/products.csv', 'platform-products', productRows],
    product_books: ['registry/product-books.csv', 'platform-product-books', links],
    book_experiences: ['registry/book-experiences.csv', 'platform-book-experiences', experiences],
    product_names: ['registry/products_en.csv', 'platform-product-names', productRows.map((row) => ({ product_id: row.product_id, name: row.product_id }))],
    book_names: ['registry/books_en.csv', 'platform-book-names', [...books].map((id) => ({ book_id: id, name: id }))],
    experience_names: ['registry/experiences_en.csv', 'platform-experience-names', experiences.map((row) => ({ book_id: row.book_id, experience_id: row.experience_id, name: row.experience_id }))]
  };
  catalog.product_config = { schema_version: 1 };
  const add = (path, contract, text) => { const entry = { path, contract, hash: hash(text), size: Buffer.byteLength(text), media_type: path.split('/')[0], mime_type: path.endsWith('.json') ? 'application/json' : 'text/csv', state: 'active' }; inventory.files = inventory.files.filter((item) => item.path !== path); inventory.files.push(entry); overlays.set(path, text); return { path, hash: entry.hash }; };
  for (const [key, [path, contract, rows]] of Object.entries(specs)) { const reference = add(path, contract, table(STAGE_A_REGISTRY_HEADERS[key], rows)); catalog.product_config[key] = key.endsWith('_names') ? { en: reference } : reference; }
  // A Media-only addition must not require an app release. The overlay checks
  // every currently app-configured tuple; unrelated new Media books and
  // experiences are outside this synthetic compatibility comparison.
  catalog.books = catalog.books.filter((entry) => books.has(entry.book_id));
  for (const entry of catalog.books) {
    const manifest = await json(join(mediaRoot, entry.manifest));
    manifest.experiences = manifest.experiences.filter((experience) => configs.has(`book/${entry.book_id}/experience/${experience.id}/configuration.json`));
    for (const experience of manifest.experiences) {
      const path = `book/${entry.book_id}/experience/${experience.id}/configuration.json`; const text = configs.get(path);
      assert.ok(text, `missing generated ${path}`);
      const reference = add(path, 'platform-experience-config', text);
      experience.configuration = path;
      manifest.files = manifest.files.filter((file) => file.path !== path); manifest.files.push(reference);
    }
    const text = JSON.stringify(manifest, null, 2) + '\n'; entry.manifest_hash = hash(text); add(entry.manifest, 'manifest', text);
  }
  const inventoryText = JSON.stringify(inventory); overlays.set(inventoryPath, inventoryText); catalog.mounts[0].inventories[0].hash = hash(inventoryText); overlays.set('catalog.json', JSON.stringify(catalog));
  const read = async (path) => overlays.has(path) ? overlays.get(path) : readFile(join(mediaRoot, path), 'utf8');
  const corrupt = structuredClone(catalog); corrupt.mounts[0].inventories[0].hash = 'f'.repeat(64);
  await assert.rejects(openMedia(async (path) => path === 'catalog.json' ? JSON.stringify(corrupt) : read(path)), /hash/i);
  const corruptManifest = structuredClone(catalog); corruptManifest.books[0].manifest_hash = 'e'.repeat(64);
  const broken = await openMedia(async (path) => path === 'catalog.json' ? JSON.stringify(corruptManifest) : read(path));
  assert.ok((await validateProductConfiguration(broken)).blocking.some((item) => /manifest/i.test(item.message)));
  const media = await openMedia(read);
  const snapshot = { catalog, files: new Map(Object.values(specs).map(([path]) => [path, overlays.get(path)])) };
  assert.deepEqual(compareStageAStructure(snapshot, appProducts), []);
  const source = { async loadBook(id) { const entry = catalog.books.find((book) => book.book_id === id); return JSON.parse(await read(entry.manifest)); }, readText: read };
  assert.deepEqual(await compareStageAExperienceConfigurations({ snapshot, products: appProducts, source }), []);
  const report = await validateProductConfiguration(media, { capabilities: { templates: ['player-1', 'player-2', 'player-3', 'player-4'] } });
  assert.deepEqual(report.blocking, [], JSON.stringify(report.blocking, null, 2));
  assert.deepEqual(report.warnings, []);
  const allProducts = await listMediaProducts(media); assert.equal(allProducts.length, registry.length);
  const hashText = async (text) => hash(text);
  const plan = await planLocalizedMetadataMutation(media, { entity: 'product', language: 'en', product_id: allProducts[0].product_id, values: { name: 'Updated name' } }, { hashText });
  assert.deepEqual(plan.validation.blocking, []);
  const staged = mutationSnapshot(media, plan);
  const output = await publish(staged, { readText: staged.readText, hashOf: async (path, text) => text === null ? staged.fileIndex.get(path)?.hash || hash(await staged.readText(path)) : hash(text) });
  assert.deepEqual(output.problems.blocking, [], JSON.stringify(output.problems.blocking, null, 2));
  const changedCatalog = JSON.parse(output.writes.find((entry) => entry.path === 'catalog.json').text);
  assert.equal(changedCatalog.product_config.product_names.en.hash, plan.writes[0].postcondition.hash);
  for (const product of allProducts) for (const book of await listMediaBooks(media, product.product_id)) for (const experience of await listMediaExperiences(media, { productId: product.product_id, bookId: book.book_id })) {
    const value = await readMediaExperience(media, { productId: product.product_id, bookId: book.book_id, experienceId: experience.experience_id });
    assert.equal(value.configuration.id, experience.experience_id);
  }
});
