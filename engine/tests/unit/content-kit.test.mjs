import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { buildReferenceGraph, checkFile, checkMediaFileSize, checkSave, collections, configuredExperiences, contentTree, describe, insertItem, listProducts, mutationSnapshot, openMedia, openMediaSnapshot, planCollectionMutation, planDefaultMutation, planItemMutation, planMove, planVariantMutation, publish, readItems, removeItem, resolveContributorPortrait, updateItem, usage, validationRegistries, validateChapterRegistry } from '../../js/content-kit.js';
import { ATTRIBUTES, coverage, resolveVariant, validateVariant } from '../../js/content-kit-v4.js';
import { loadMediaBookExperience } from '../../js/media-experience-adapter.js';
import { discoverExperiences, RegressionMediaSource, loadExperienceCase } from '../../scripts/regression-index.mjs';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const mediaRoot = process.env.MYGITA_MEDIA_ROOT || path.resolve(repoRoot, '../media');
const readText = (logicalPath) => readFile(path.join(mediaRoot, logicalPath), 'utf8');

async function localWorkspace() {
  const context = { document: { currentScript: { src: new URL('engine/js/local-workspace.js', `file://${repoRoot}/`).href } }, URL };
  context.globalThis = context;
  vm.runInNewContext(await readFile(path.join(repoRoot, 'engine/js/local-workspace.js'), 'utf8'), context);
  return context.__MYGITA_LOCAL_WORKSPACE__;
}

async function editableFiles() {
  const media = await openMedia(readText);
  const files = [];
  for (const book of media.books) {
    for (const node of await contentTree(media, book.id)) files.push(...node.files.filter((file) => file.editable));
  }
  return { media, files };
}

const changedLines = (before, after) => {
  const a = before.split('\n');
  const b = after.split('\n');
  return a.map((line, index) => (line === b[index] ? -1 : index)).filter((index) => index >= 0);
};
const hashText = async (text) => createHash('sha256').update(text).digest('hex');

test('media file size policy validates use, MIME type and exact byte boundaries', () => {
  const examples = [['image', 'image/webp', 5 * 1024 * 1024], ['image', 'image/svg+xml', 5 * 1024 * 1024], ['audio', 'audio/ogg', 10 * 1024 * 1024], ['deck', 'application/json', 1024 * 1024], ['acharya-portrait', 'image/png', 150 * 1024], ['acharya-portrait', 'image/webp', 150 * 1024]];
  for (const [use, mimeType, maxBytes] of examples) {
    assert.equal(describe().mediaFileSizeLimits[use].maxBytes, maxBytes);
    assert.equal(checkMediaFileSize({ use, mimeType, sizeBytes: maxBytes }).ok, true);
    const failure = checkMediaFileSize({ use, mimeType, sizeBytes: maxBytes + 1 });
    assert.equal(failure.ok, false); assert.equal(failure.code, 'file_too_large'); assert.equal(failure.maxBytes, maxBytes);
  }
  for (const input of [{ use: 'missing', mimeType: 'image/png', sizeBytes: 1 }, { use: 'acharya-portrait', mimeType: 'image/svg+xml', sizeBytes: 1 }, { use: 'image', mimeType: '', sizeBytes: 1 }, { use: 'image', mimeType: 'image/png', sizeBytes: -1 }, { use: 'image', mimeType: 'image/png', sizeBytes: 1.5 }, { use: 'audio', mimeType: 'audio/ogg' }]) assert.equal(checkMediaFileSize(input).ok, false);
});

test('contemplation coverage distinguishes present blank questions', async (t) => {
  const media = await openMedia(readText);
  let collection, variant;
  for (const book of media.books) {
    for (const candidate of await collections(media, book.id)) {
      const match = candidate.content_type === 'question' && candidate.parts.text?.variants.find((item) => item.items.length && item.content_fields?.includes('text'));
      if (match) { collection = candidate; variant = match; break; }
    }
    if (variant) break;
  }
  if (!variant) return t.skip('No question variant with items in current Media');
  assert.deepEqual(variant.content_fields, ['text']);
  const report = coverage(collection, 'text').variants.find((entry) => entry.variant_id === variant.variant_id);
  const expectedBlank = collection.parts.text.expected_keys.filter((key) => variant.items.some((item) => item.key === key && !item.values.text.trim()));
  assert.deepEqual(report.blank_keys, expectedBlank);
  const sample = collection.parts.text.expected_keys.filter((key) => variant.items.some((item) => item.key === key)).slice(0, 5);
  if (!sample.length) return t.skip('No expected question keys in current Media');
  const snapshot = { ...collection, parts: { ...collection.parts, text: { ...collection.parts.text, variants: [{ ...variant, items: variant.items.map((item) => sample.includes(item.key) ? { ...item, values: { ...item.values, text: ' ' } } : item) }] } } };
  const blank = coverage(snapshot, 'text').variants[0].blank_keys;
  for (const key of sample) assert.ok(blank.includes(key));
});

test('editor field descriptions expose labels, required flags and consistent validation', () => {
  const file = { path: 'book/test/verses/master_sa.csv', contract: 'source-master' };
  const text = 'cid#snum#sid#shloka_raw#shloka#word_by_word#meaning#word_by_word_meaning\n1#1#1.1#raw#verse#words#meaning#details\n';
  const fields = Object.fromEntries(readItems(file, text).fields.map((entry) => [entry.name, entry]));
  assert.deepEqual(fields.sid, { name: 'sid', label: 'Verse ID', editable: false, type: 'text', required: true });
  assert.equal(fields.shloka_raw.label, 'Original shloka');
  assert.equal(fields.meaning.type, 'multiline');
  assert.equal(fields.meaning.required, false);
  assert.equal(fields.word_by_word_meaning.label, 'Word-by-word meaning');
  assert.deepEqual(checkFile(file, text.replace('#words#meaning#', '#words#first\\nsecond#')), []);
  const chapter = { path: 'book/test/registry/chapters_en.csv', contract: 'book-chapter-names' };
  assert.equal(readItems(chapter, 'cid#name\n1#First\n').fields.find((entry) => entry.name === 'name').required, true);
  assert.ok(checkFile(chapter, 'cid#name\n1#\n').some((problem) => problem.field === 'name'));
  const runtime = { path: 'book/test/runtime/registry/verses/master_sa.csv', contract: 'source-master' };
  assert.ok(readItems(runtime, text).fields.every((entry) => entry.editable === false));
  assert.throws(() => updateItem(runtime, text, '1.1', { meaning: 'changed' }), /read-only/);
  assert.equal(readItems({ path: 'deck/test.json', contract: 'deck' }, '{}').fields[0].required, true);
});

test('chapter registries render every configured book', async () => {
  const source = new RegressionMediaSource(mediaRoot);
  for (const entry of await discoverExperiences()) {
    const dataset = await loadExperienceCase(entry, source);
    assert.ok(dataset.rows.length, `${entry.book} renders verses`);
    assert.ok(dataset.rows.every((row) => row.source.chapterName && Number.isInteger(row.source.chapterOrder)), `${entry.book} joins names and order`);
  }
});

test('chapter registry validates verse membership, order, and localized names', () => {
  const chapters = { rows: [{ cid: '1', order: '1' }, { cid: '2', order: '2' }] };
  const masters = { sa: { rows: [{ cid: '1', sid: '1.1' }, { cid: '2', sid: '2.1' }] } };
  const names = { en: { rows: [{ cid: '1', name: 'First' }] } };
  assert.deepEqual(validateChapterRegistry({ chapters, masters, names, languages: ['sa', 'en'] }), []);
  assert.ok(validateChapterRegistry({ chapters: { rows: [{ cid: '1', order: '1' }, { cid: '2', order: '1' }] }, masters, names, languages: ['en'] }).some((problem) => problem.field === 'order'));
  assert.ok(validateChapterRegistry({ chapters, masters: { sa: { rows: [{ cid: '3', sid: '3.1' }] } }, names, languages: ['en'] }).some((problem) => /unknown chapter/.test(problem.message)));
  assert.ok(validateChapterRegistry({ chapters, masters: { sa: { rows: [{ cid: '1', sid: '1.1' }] } }, names, languages: ['en'] }).some((problem) => /no verse/.test(problem.message)));
  const file = { path: 'book/test/registry/chapters_en.csv', contract: 'book-chapter-names' };
  assert.equal(updateItem(file, 'cid#name\n1#First\n2#Second\n', '1', { name: 'Renamed' }), 'cid#name\n1#Renamed\n2#Second\n');
});

function portraitMedia({ roles = 'acharya', portraitUrl = 'image/profile/acharya/jai-sadguru-1.webp', mimeType = 'image/webp', inventoried = true } = {}) {
  const fileIndex = new Map();
  if (inventoried) fileIndex.set(portraitUrl, Object.freeze({ path: portraitUrl, mime_type: mimeType, hash: 'a'.repeat(64), mountId: 'media' }));
  return {
    registries: { contributors: { path: 'registry/contributors.csv', rows: [{ contributor_id: 'jai-sadguru', name: 'Jai Sadguru', roles, portrait_url: portraitUrl }] } },
    fileIndex
  };
}

test('products list their books and normalized languages from the local workspace', async () => {
  const products = listProducts(await localWorkspace());
  for (const entry of await discoverExperiences()) assert.ok(products.find((product) => product.id === entry.productId)?.bookIds.includes(entry.book));
  assert.deepEqual(products.flatMap((product) => product.problems), []);
});

test('configured experiences expose kit-4 binding slots and resolvable composition rows', async () => {
  const workspace = await localWorkspace();
  const media = await openMedia(readText);
  const experiences = await configuredExperiences(workspace, media);
  assert.deepEqual([...new Set(experiences.map((entry) => entry.experience_id))].sort(), [...new Set((await discoverExperiences()).map((entry) => entry.experience))].sort());
  const collectionsByBook = new Map();
  for (const book of media.books) collectionsByBook.set(book.id, await collections(media, book.id));
  for (const experience of experiences) {
    assert.ok(Object.keys(experience.bindings).length, `${experience.experience_id} has binding slots`);
    for (const row of experience.rows) {
      const slot = experience.bindings[row.binding_slot_id];
      assert.ok(slot, `${row.binding_slot_id} is declared`);
      assert.equal(row.content_type, slot.content_type);
      const collection = collectionsByBook.get(row.book_id).find((entry) => entry.content_type === row.content_type && entry.collection_id === row.collection_id);
      assert.ok(collection, `${row.collection_id} exists`);
      const resolved = resolveVariant(collection, { part: slot.part, key: row.item_key, preferences: slot.variantPreferences, renditionPreferences: slot.renditionPreferences, capabilities: { formats: ['mp3', 'ogg', 'opus', 'webp', 'png', 'svg', 'jpg', 'json'] } });
      assert.ok(resolved.variant, `${experience.experience_id}/${row.binding_slot_id}/${row.owner_key} resolves`);
    }
  }
});

test('usage reports every configured experience that uses a referenced collection', async (t) => {
  const workspace = await localWorkspace(); const media = await openMedia(readText);
  const experiences = await configuredExperiences(workspace, media);
  const row = experiences.flatMap((entry) => entry.rows).find((entry) => entry.content_type === 'audio');
  if (!row) return t.skip('No configured audio reference in current Media');
  const target = { book_id: row.book_id, content_type: row.content_type, collection_id: row.collection_id };
  const expected = [...new Set(experiences.flatMap((experience) => experience.rows.filter((entry) => entry.book_id === target.book_id && entry.content_type === target.content_type && entry.collection_id === target.collection_id).map((entry) => `${experience.experience_id}/${entry.binding_slot_id}`)))].sort();
  const result = await usage(workspace, media, target, { experiences });
  assert.deepEqual([...new Set(result.map((entry) => `${entry.experience_id}/${entry.binding_slot_id}`))].sort(), expected);
});

test('the media root opens every book with its declared languages', async () => {
  const media = await openMedia(readText);
  assert.ok(media.inventoryParts.length);
  assert.ok(media.fileIndex.size);
  const languages = new Set(media.registries.languages.rows.map((row) => row.language_id));
  for (const book of media.books) {
    assert.deepEqual(book.problems, []);
    assert.ok([...book.languages].every((language) => languages.has(language)));
  }
  const registries = validationRegistries(media);
  assert.ok(registries.languages.length);
  assert.ok(registries.contributors.length);
  assert.ok(registries.contributors.every((id) => media.registries.contributors.rows.some((row) => row.contributor_id === id)));
});

test('contributor portraits validate their public Acharya role, inventory and image MIME type', () => {
  const webp = resolveContributorPortrait(portraitMedia(), 'jai-sadguru');
  assert.equal(webp.portrait_url, 'image/profile/acharya/jai-sadguru-1.webp');
  assert.equal(webp.file.mime_type, 'image/webp');
  const png = resolveContributorPortrait(portraitMedia({ portraitUrl: 'image/profile/acharya/jai-sadguru-2.png', mimeType: 'image/png' }), 'jai-sadguru');
  assert.equal(png.file.mime_type, 'image/png');
  assert.throws(() => resolveContributorPortrait(portraitMedia({ roles: 'voice' }), 'jai-sadguru'), /Acharya/i);
  assert.throws(() => resolveContributorPortrait(portraitMedia({ inventoried: false }), 'jai-sadguru'), /inventoried/i);
  assert.throws(() => resolveContributorPortrait(portraitMedia({ mimeType: 'image/jpeg' }), 'jai-sadguru'), /WebP or PNG/i);
});

test('a bad portrait is reported without preventing the media root from opening, but blocks publication', async () => {
  const readWithBadPortrait = async (logicalPath) => logicalPath === 'registry/contributors.csv'
    ? 'contributor_id#name#roles#portrait_url\ntest-missing-portrait#Test Acharya#acharya#image/profile/acharya/test-missing-portrait-1.webp\n'
    : readText(logicalPath);
  const media = await openMedia(readWithBadPortrait);
  assert.equal(media.books.length, 3);
  assert.ok(media.problems.some((problem) => problem.field === 'portrait_url' && /not inventoried/i.test(problem.message)));
  const preview = await publish(media, { readText: readWithBadPortrait, hashOf: async (logicalPath, replacement = null) => hashText(replacement ?? await readWithBadPortrait(logicalPath)) });
  assert.ok(preview.problems.blocking.some((problem) => problem.field === 'portrait_url'));
});

test('contributor portrait_url is optional and uses a strict logical image path', () => {
  const contributors = { path: 'registry/contributors.csv', contract: 'ck4-contributors-registry' };
  assert.deepEqual(checkFile(contributors, 'contributor_id#name#roles\nswami-brahmananda#Swami Brahmananda#voice\n'), []);
  const problems = checkFile(contributors, 'contributor_id#name#roles#portrait_url\njai-sadguru#Jai Sadguru#voice#image/profile/acharya/jai-sadguru-1.webp\n');
  assert.equal(problems.length, 1);
  assert.match(problems[0].message, /Acharya/i);
});

test('a workspace requiring a newer kit is rejected before any content is activated', async () => {
  const catalog = JSON.parse(await readText('catalog.json'));
  catalog.minimum_kit_version = '4.99999999-999999';
  await assert.rejects(openMediaSnapshot({ catalogText: JSON.stringify(catalog), texts: {} }), (error) => error.code === 'KIT_UPDATE_REQUIRED');
  catalog.minimum_kit_version = '10.20261107-000000';
  await assert.rejects(openMediaSnapshot({ catalogText: JSON.stringify(catalog), texts: {} }), (error) => error.code === 'KIT_UPDATE_REQUIRED');
  catalog.minimum_kit_version = 'not-a-version';
  await assert.rejects(openMediaSnapshot({ catalogText: JSON.stringify(catalog), texts: {} }), (error) => error.code === 'INVALID_KIT_VERSION');
});

test('the Content-Kit 4 tree separates collections and assigns every book file once', async () => {
  const media = await openMedia(readText);
  for (const book of media.books) {
    const tree = await contentTree(media, book.id);
    const semantic = tree.filter((node) => node.kind !== 'resources');
    const paths = semantic.flatMap((node) => node.files.map((file) => file.path));
    assert.equal(paths.length, new Set(paths).size, `${book.id} files have one semantic assignment`);
    assert.equal(paths.length, book.manifest.files.length + 1, `${book.id} inventory includes its manifest`);
    assert.equal(tree.find((node) => node.kind === 'other'), undefined, `${book.id} has no unclassified files`);
  }
});

test('canonical collections expose validated variants, stable keys and current renditions', async () => {
  const media = await openMedia(readText);
  const registries = validationRegistries(media);
  for (const book of media.books) for (const collection of await collections(media, book.id)) {
    assert.deepEqual(collection.problems, [], `${collection.collection_id} has no contract problems`);
    for (const [partId, part] of Object.entries(collection.parts)) {
      assert.deepEqual(part.expected_keys, part.variants.find((variant) => variant.variant_id === part.default_variant_id)?.items.map((item) => item.key) || []);
      for (const variant of part.variants) validateVariant(collection.content_type, partId, variant, registries);
    }
  }
});

test('field types come from contracts and committed single-line values contain no line breaks', async () => {
  const { media, files } = await editableFiles();
  const localized = describe().contracts['localized-master'];
  assert.equal(localized.fields.transliteration.type, 'multiline');
  assert.equal(localized.fields.meaning.type, 'multiline');
  assert.equal(localized.fields.word_by_word_meaning.type, 'multiline');
  assert.equal(describe().contracts['illustration-metadata'].fields.alt_text.type, 'multiline');
  assert.equal(describe().contracts['illustration-metadata'].fields.alt, undefined);
  for (const file of files.filter((entry) => entry.path.endsWith('.csv'))) {
    const parsed = readItems(file, await readText(file.path));
    for (const field of parsed.fields.filter((entry) => entry.type === 'text')) {
      for (const item of parsed.items) assert.doesNotMatch(String(item.values[field.name] || ''), /[\r\n]/, `${file.path} ${item.key} ${field.name}`);
    }
    assert.deepEqual(checkFile(file, await readText(file.path)), []);
  }
  assert.ok([...media.fileIndex.values()].every((entry) => describe().contracts[entry.contract]));
});

test('typed validation reports bad number, millisecond, hash and path values', () => {
  const file = { path: 'book/test/segments.csv', contract: 'media-segments' };
  const text = 'segment#media_hash#start_ms#end_ms#slide_id#sid#cue_id\n0#bad#-1#x##1.1#\n';
  const problems = checkFile(file, text);
  assert.ok(problems.some((problem) => problem.field === 'segment'));
  assert.ok(problems.some((problem) => problem.field === 'media_hash'));
  assert.ok(problems.some((problem) => problem.field === 'start_ms'));
  assert.ok(problems.some((problem) => problem.field === 'end_ms'));
});

test('the pure reference graph produces a grace-aware move plan for Media Admin', () => {
  const graph = buildReferenceGraph([
    { path: 'book/test/catalog.csv', text: 'sid#order#image_url\n1.1#1#image/test/shared.webp\n' },
    { path: 'book/test/other.csv', text: 'sid#order#image_url\n1.2#1#image/test/shared.webp\n' },
    { path: 'image/test/shared.webp', text: '' }
  ]);
  assert.equal(graph.related('image/test/shared.webp').length, 2);
  const plan = planMove(graph, 'image/test/shared.webp', 'image/test/moved.webp', { retainUntil: '2026-12-07T00:00:00Z', retireAfterVersion: 'release-2' });
  assert.equal(plan.writes.length, 2);
  assert.equal(plan.physical[1].operation, 'retire');
  assert.equal(plan.publishOrder.at(-1), 'media.ver');
});

test('the content tree offers every editable text file the manifests reference', async () => {
  const { media, files } = await editableFiles();
  const offered = new Set(files.map((file) => file.path));
  const editableKind = /\/(?:verses\/master_[a-z]+|registry\/verse\/metadata\/[^/]+\/master_[a-z]+|(?:questions|illustration)\/[^/]+\/master_[a-z]+)\.csv$/;
  for (const book of media.books) {
    for (const entry of book.manifest.files.filter((entry) => editableKind.test(entry.path))) {
      assert.ok(offered.has(entry.path), `${entry.path} is offered for editing`);
    }
  }
  for (const book of media.books) {
    const nodes = await contentTree(media, book.id);
    for (const node of nodes.filter((entry) => entry.kind === 'collection')) assert.ok(node.id && Array.isArray(node.files));
  }
});

test('runtime views are generated, read-only and rebuilt from canonical content during publish', async (t) => {
  const media = await openMedia(readText);
  let runtimeFile, canonicalFile;
  for (const book of media.books) {
    const files = (await contentTree(media, book.id)).flatMap((node) => node.files);
    for (const candidate of files.filter((file) => file.contract === 'runtime-verse-details')) {
      const canonical = files.find((file) => file.contract === 'verse-details' && file.language === candidate.language);
      if (canonical) { runtimeFile = candidate; canonicalFile = canonical; break; }
    }
    if (runtimeFile) break;
  }
  if (!runtimeFile) return t.skip('No generated and canonical verse metadata pair in current Media');
  const runtimePath = runtimeFile.path;
  assert.equal(runtimeFile.generated, true);
  assert.equal(runtimeFile.editable, false);
  const runtimeText = await readText(runtimePath);
  const runtimeKey = readItems(runtimeFile, runtimeText).items[0]?.key;
  assert.ok(runtimeKey);
  assert.throws(() => updateItem(runtimeFile, runtimeText, runtimeKey, { title: 'Direct edit' }), /generated/);

  const canonicalPath = canonicalFile.path;
  const original = await readText(canonicalPath);
  const item = readItems(canonicalFile, original).items[0];
  assert.ok(item);
  const changed = updateItem(canonicalFile, original, item.key, { name: `${item.values.name} publish acceptance` });
  assert.notEqual(changed, original);
  const readOverride = async (logicalPath) => logicalPath === canonicalPath ? changed : readText(logicalPath);
  const hashOf = async (logicalPath, override = null) => createHash('sha256').update(override == null ? await readOverride(logicalPath) : override).digest('hex');
  const result = await publish(media, { readText: readOverride, hashOf, releaseLabel: media.catalog.content_version, updatedAt: media.catalog.updated_at });
  assert.deepEqual(result.problems.blocking, []);
  const runtimeWrite = result.writes.find((write) => write.path === runtimePath);
  assert.ok(runtimeWrite);
  assert.match(runtimeWrite.text, /publish acceptance/);
});

test('publication preserves navigation declarations and blocks invalid staged views', async (t) => {
  const original = await openMedia(readText);
  const candidate = (await discoverExperiences()).find((entry) => entry.config.resources?.sequence);
  if (!candidate) return t.skip('No configured experience sequence in current Media');
  const book = original.books.find((entry) => entry.id === candidate.book);
  const dataset = await loadExperienceCase(candidate, new RegressionMediaSource(mediaRoot));
  const validSid = dataset.rows[0]?.sid;
  if (!validSid) return t.skip('No verse available for navigation validation');
  const manifest = structuredClone(book.manifest);
  const experience = manifest.experiences.find((entry) => entry.id === candidate.experience);
  const prefix = `${path.posix.dirname(candidate.config.resources.sequence)}/`;
  const files = {
    [`${prefix}views.csv`]: ['navigation-views', `view_id#order#enabled#type#sequence\nchapters#1#true#chapter#${candidate.config.resources.sequence}\ntopic#2#true#grouped#${prefix}topic.csv\n`],
    [`${prefix}views_en.csv`]: ['navigation-view-names', 'view_id#name\nchapters#Chapters\ntopic#Topic\n'],
    [`${prefix}groups.csv`]: ['navigation-groups', 'view_id#group_id#parent_id#chapter\ntopic#one##\n'],
    [`${prefix}groups_en.csv`]: ['navigation-group-names', 'view_id#group_id#name\ntopic#one#One\n'],
    [`${prefix}topic.csv`]: ['navigation-sequence', `position#group_id#sid#role\n1#one#${validSid}#anchor\n`]
  };
  experience.navigation = { views: `${prefix}views.csv`, view_names: { en: `${prefix}views_en.csv` }, groups: `${prefix}groups.csv`, group_names: { en: `${prefix}groups_en.csv` } };
  const fileIndex = new Map(original.fileIndex);
  for (const [file, [contract, text]] of Object.entries(files)) { manifest.files.push({ path: file, hash: await hashText(text) }); fileIndex.set(file, { path: file, contract }); }
  const stagedRead = (file) => files[file] ? Promise.resolve(files[file][1]) : readText(file);
  const staged = { ...original, fileIndex, books: original.books.map((entry) => entry.id === book.id ? { ...entry, manifest } : entry), readText: stagedRead };
  const experienceNode = (await contentTree(staged, book.id)).find((node) => node.kind === 'experience' && node.id === candidate.experience);
  assert.equal(experienceNode.files.find((file) => file.path === `${prefix}views_en.csv`).language, 'en');
  assert.ok(experienceNode.files.some((file) => file.path === `${prefix}topic.csv`));
  const hashOf = async (file, replacement = null) => hashText(replacement ?? await stagedRead(file));
  const result = await publish(staged, { readText: stagedRead, hashOf });
  assert.deepEqual(result.problems.blocking, []);
  const manifestWrite = result.writes.find((entry) => entry.path === book.manifestPath);
  assert.deepEqual(JSON.parse(manifestWrite.text).experiences.find((entry) => entry.id === candidate.experience).navigation, experience.navigation);
  let invalidSid = '999999.999999';
  while (dataset.rows.some((row) => row.sid === invalidSid)) invalidSid = `9${invalidSid}`;
  files[`${prefix}topic.csv`][1] = files[`${prefix}topic.csv`][1].replace(validSid, invalidSid);
  const invalid = await publish(staged, { readText: stagedRead, hashOf });
  assert.ok(invalid.problems.blocking.some((problem) => /unknown SID/i.test(problem.message)));
});

test('item mutation plans add, change and remove through a validated snapshot', async (t) => {
  const media = await openMedia(readText);
  let book, collection, variant;
  for (const candidateBook of media.books) {
    for (const candidate of await collections(media, candidateBook.id)) {
      const match = candidate.content_type === 'question' && candidate.parts.text?.variants.find((item) => item.items.length);
      if (match) { book = candidateBook; collection = candidate; variant = match; break; }
    }
    if (variant) break;
  }
  if (!variant) return t.skip('No question variant with items in current Media');
  const target = { book_id: book.id, content_type: 'question', collection_id: collection.collection_id, part: 'text', variant_id: variant.variant_id };
  const firstKey = variant.items[0].key;
  const changedPlan = await planItemMutation(media, { ...target, operation: 'change', key: firstKey, values: { text: 'Changed through a plan' } }, { hashText });
  assert.ok(changedPlan.writes.every((write) => write.text && write.precondition && write.postcondition.hash));
  let snapshot = mutationSnapshot(media, changedPlan);
  collection = (await collections(snapshot, book.id)).find((entry) => entry.collection_id === target.collection_id);
  assert.equal(collection.parts.text.variants.find((entry) => entry.variant_id === variant.variant_id).items.find((item) => item.key === firstKey).values.text, 'Changed through a plan');
  const publishPreview = await publish(snapshot, { readText: snapshot.readText, hashOf: async (path, replacement = null) => hashText(replacement ?? await snapshot.readText(path)), releaseLabel: media.catalog.content_version, updatedAt: media.catalog.updated_at });
  assert.deepEqual(publishPreview.problems.blocking, []);
  assert.ok(publishPreview.writes.some((write) => write.path === book.manifestPath));

  let sid = '999999.1';
  while (variant.items.some((item) => item.key === `${sid}:1`)) sid = `9${sid}`;
  const addedKey = `${sid}:1`;
  const addPlan = await planItemMutation(snapshot, { ...target, operation: 'add', values: { sid, order: '1', text: 'New question' }, after: firstKey }, { hashText });
  snapshot = mutationSnapshot(snapshot, addPlan);
  collection = (await collections(snapshot, book.id)).find((entry) => entry.collection_id === target.collection_id);
  assert.ok(collection.parts.text.variants.find((entry) => entry.variant_id === variant.variant_id).items.some((item) => item.key === addedKey));

  const removePlan = await planItemMutation(snapshot, { ...target, operation: 'remove', key: addedKey }, { hashText });
  snapshot = mutationSnapshot(snapshot, removePlan);
  collection = (await collections(snapshot, book.id)).find((entry) => entry.collection_id === target.collection_id);
  assert.equal(collection.parts.text.variants.find((entry) => entry.variant_id === variant.variant_id).items.some((item) => item.key === addedKey), false);
  assert.ok(removePlan.affected.runtime.length);
});

test('variant and default plans add and retarget a valid semantic variant', async (t) => {
  const media = await openMedia(readText);
  let book, existing;
  for (const candidateBook of media.books) {
    existing = (await collections(media, candidateBook.id)).find((item) => item.content_type === 'question' && item.parts.text?.variants.some((variant) => variant.items.length));
    if (existing) { book = candidateBook; break; }
  }
  if (!existing) return t.skip('No question collection with items in current Media');
  const current = existing.parts.text.variants[0];
  const languages = validationRegistries(media).languages;
  if (languages.length < 2) return t.skip('Two registered languages are needed to exercise variant changes');
  const initialLanguage = languages.find((id) => !existing.parts.text.variants.some((variant) => variant.attributes.languages?.includes(id))) || languages[0];
  const changedLanguage = languages.find((id) => id !== initialLanguage);
  let variantId = 'regression-variant';
  while (existing.parts.text.variants.some((variant) => variant.variant_id === variantId)) variantId += '-test';
  const target = { book_id: book.id, content_type: 'question', collection_id: existing.collection_id, part: 'text' };
  const sample = current.items[0].values;
  const contentUrl = `${current.content_url.slice(0, current.content_url.lastIndexOf('/') + 1)}${variantId}.csv`;
  const variantPlan = await planVariantMutation(media, { ...target, operation: 'add', variant_id: variantId, attributes: { languages: [initialLanguage] }, content_url: contentUrl, contract: 'question-master', content_text: `sid#order#text\n${sample.sid}#${sample.order}#Sample question\n` }, { hashText });
  let snapshot = mutationSnapshot(media, variantPlan);
  let collection = (await collections(snapshot, book.id)).find((entry) => entry.collection_id === target.collection_id);
  const added = collection.parts.text.variants.find((entry) => entry.variant_id === variantId);
  assert.deepEqual(validateVariant('question', 'text', added, validationRegistries(snapshot)).attributes.languages, [initialLanguage]);

  const changePlan = await planVariantMutation(snapshot, { ...target, operation: 'change', variant_id: variantId, attributes: { languages: [changedLanguage] } }, { hashText });
  snapshot = mutationSnapshot(snapshot, changePlan);
  collection = (await collections(snapshot, book.id)).find((entry) => entry.collection_id === target.collection_id);
  assert.deepEqual(collection.parts.text.variants.find((entry) => entry.variant_id === variantId).attributes.languages, [changedLanguage]);

  const defaultPlan = await planDefaultMutation(snapshot, { ...target, variant_id: variantId }, { hashText });
  snapshot = mutationSnapshot(snapshot, defaultPlan);
  collection = (await collections(snapshot, book.id)).find((entry) => entry.collection_id === target.collection_id);
  assert.equal(collection.parts.text.default_variant_id, variantId);
});

test('collection plans add and change a complete collection through one snapshot', async (t) => {
  const media = await openMedia(readText);
  const book = media.books.find((entry) => entry.manifest.collections.some((collection) => collection.content_type === 'question'));
  if (!book) return t.skip('No book declares a question collection registry');
  const existing = await collections(media, book.id);
  let id = 'regression-sample';
  while (existing.some((collection) => collection.collection_id === id)) id += '-test';
  const base = path.posix.dirname(book.manifestPath);
  const language = validationRegistries(media).languages[0];
  if (!language) return t.skip('No language registered');
  const plan = await planCollectionMutation(media, {
    operation: 'add', book_id: book.id, content_type: 'question',
    collection: { collection_id: id, contributors: '', license: 'CC0-1.0', source: 'test' },
    index: { path: `${base}/questions/${id}/catalog.csv`, contract: 'question-catalog', text: 'sid#order#line_type\n1.1#1#question\n' },
    parts: {
      text: { default_variant_id: 'text-test', variant_id: 'text-test', attributes: { languages: [language] }, content_url: `${base}/questions/${id}/master_${language}.csv`, contract: 'question-master', content_text: 'sid#order#text\n1.1#1#A sample question?\n' },
      'collection-metadata': { default_variant_id: 'metadata-test', variant_id: 'metadata-test', attributes: { languages: [language] }, content_url: `${base}/registry/question/metadata/${id}-${language}.csv`, contract: 'ck4-collection-metadata', content_text: `collection_id#title#short_name#description#attribution\n${id}#Sample contemplation#Sample#Test collection#\n` }
    }
  }, { hashText });
  let snapshot = mutationSnapshot(media, plan);
  let collection = (await collections(snapshot, book.id)).find((entry) => entry.collection_id === id);
  assert.equal(collection.license, 'CC0-1.0');
  assert.deepEqual(collection.problems, []);
  const changePlan = await planCollectionMutation(snapshot, { operation: 'change', book_id: book.id, content_type: 'question', collection_id: id, values: { license: 'CC-BY-4.0' } }, { hashText });
  snapshot = mutationSnapshot(snapshot, changePlan);
  collection = (await collections(snapshot, book.id)).find((entry) => entry.collection_id === id);
  assert.equal(collection.license, 'CC-BY-4.0');
  assert.ok(plan.affected.manifests.includes(book.manifestPath));
  assert.ok(plan.affected.activation.includes('media.ver'));
});

test('editing a field and restoring it gives byte-identical text for every editable file', async () => {
  const { files } = await editableFiles();
  for (const file of files.filter((entry) => entry.path.endsWith('.csv'))) {
    const text = await readText(file.path);
    const { fields, items } = readItems(file, text);
    const editable = fields.find((entry) => entry.editable);
    if (!editable || !items.length) continue;
    const field = editable.name;
    for (const item of [items[0], items[Math.floor(items.length / 2)], items.at(-1)]) {
      assert.equal(updateItem(file, text, item.key, item.values), text, `${file.path} ${item.key} unchanged`);
      const edited = updateItem(file, text, item.key, { [field]: `${item.values[field]} edited` });
      assert.equal(changedLines(text, edited).length, 1, `${file.path} ${item.key} changes one line`);
      const restored = readItems(file, edited).items.find((entry) => entry.key === item.key);
      assert.equal(updateItem(file, edited, item.key, { [field]: item.values[field] }), text, `${file.path} ${item.key} restores`);
      assert.equal(restored.values[field], `${item.values[field]} edited`);
    }
  }
});

test('Content-Kit 4 describes a data-driven API and edits JSON descriptors safely', async () => {
  const api = describe();
  assert.equal(api.api, 4);
  assert.match(api.version, /^4\.\d{8}-\d{6}$/);
  assert.ok(api.contracts['source-master']);
  assert.ok(api.contracts.deck);
  const { files } = await editableFiles();
  const file = files.find((entry) => entry.contract === 'deck');
  assert.ok(file, 'a deck descriptor is exposed');
  const text = await readText(file.path);
  const parsed = JSON.parse(text);
  parsed.test_note = 'round trip';
  const edited = updateItem(file, text, file.path, { json: `${JSON.stringify(parsed, null, 2)}\n` });
  assert.equal(JSON.parse(edited).test_note, 'round trip');
  assert.throws(() => updateItem(file, text, file.path, { json: '{broken' }), /JSON/);
});

test('CSV records can be inserted and removed without disturbing surrounding bytes', () => {
  const file = { path: 'book/test/questions/sample/master_en.csv', contract: 'question-master' };
  const text = 'sid#order#text\n1.1#1#One\n1.1#3#Three\n';
  const inserted = insertItem(file, text, { sid: '1.1', order: '2', text: 'Two' }, { after: '1.1:1' });
  assert.equal(inserted, 'sid#order#text\n1.1#1#One\n1.1#2#Two\n1.1#3#Three\n');
  assert.equal(removeItem(file, inserted, '1.1:2'), text);
});

test('connected save checks block dangling collection items and missing assets', async (t) => {
  const media = await openMedia(readText);
  const files = (await Promise.all(media.books.map((book) => contentTree(media, book.id)))).flat(2).flatMap((group) => group.files);
  const composition = files.find((file) => file.contract === 'media-composition');
  if (!composition) return t.skip('No media composition in current Media');
  const compositionText = await readText(composition.path);
  const compositionItem = readItems(composition, compositionText).items[0];
  if (!compositionItem) return t.skip('No media composition item in current Media');
  const broken = updateItem(composition, compositionText, compositionItem.key, { collection: 'missing-collection' });
  const dangling = await checkSave(media, composition, broken, { readText });
  assert.ok(dangling.blocking.some((problem) => /missing-collection/.test(problem.message)));

  let imageCatalog = null;
  for (const candidate of files.filter((file) => file.contract === 'illustration-catalog')) {
    if (readItems(candidate, await readText(candidate.path)).items.length) { imageCatalog = candidate; break; }
  }
  if (!imageCatalog) return t.skip('No populated illustration catalog in current Media');
  const assetCheck = await checkSave(media, imageCatalog, await readText(imageCatalog.path), { readText, exists: async () => false });
  assert.ok(assetCheck.blocking.some((problem) => /Referenced asset does not exist/.test(problem.message)));
});

test('updates enforce the collection contract', async (t) => {
  const media = await openMedia(readText);
  const files = (await Promise.all(media.books.map((book) => contentTree(media, book.id)))).flat(2).flatMap((node) => node.files);
  const file = files.find((entry) => entry.contract === 'localized-master');
  if (!file) return t.skip('No localized verse master in current Media');
  const text = await readText(file.path);
  const items = readItems(file, text).items;
  if (!items.length) return t.skip('Localized verse master has no items');
  const key = items[0].key;
  let missing = '999999.999999';
  while (items.some((item) => item.key === missing)) missing = `9${missing}`;
  assert.throws(() => updateItem(file, text, key, { meaning: 'a # b' }), (error) => error.field === 'meaning' && /# character/.test(error.message));
  assert.throws(() => updateItem(file, text, key, { sid: missing }), (error) => error.field === 'sid');
  assert.throws(() => updateItem(file, text, key, { chapter_name: 'Changed' }), (error) => error.field === 'chapter_name');
  assert.throws(() => updateItem(file, text, key, { unknown: 'x' }), (error) => error.field === 'unknown');
  assert.throws(() => updateItem(file, text, missing, { meaning: 'x' }), (error) => error.key === missing);
  const multiline = updateItem(file, text, key, { meaning: 'first\nsecond' });
  assert.match(multiline, /#first\\nsecond#/);
  assert.equal(readItems(file, multiline).items.find((item) => item.key === key).values.meaning, 'first\nsecond');
});

test('chapter names can be edited in the applicable source', async (t) => {
  const media = await openMedia(readText);
  const files = (await Promise.all(media.books.map((book) => contentTree(media, book.id)))).flat(2).flatMap((node) => node.files);
  const chapterFile = files.find((entry) => entry.contract === 'book-chapter-names');
  if (chapterFile) {
    const text = await readText(chapterFile.path);
    const key = readItems(chapterFile, text).items[0]?.key;
    if (!key) return t.skip('Chapter names file has no entries');
    const renamed = updateItem(chapterFile, text, key, { name: 'Renamed Chapter' });
    assert.equal(changedLines(text, renamed).length, 1);
    assert.equal(readItems(chapterFile, renamed).items.find((item) => item.key === key).values.name, 'Renamed Chapter');
    return;
  }
  t.skip('No chapter names file in current Media');
});

test('line endings, byte order mark and blank lines survive an edit', () => {
  const file = { path: 'book/test/questions/sample/master_en.csv', contract: 'question-master' };
  const text = '﻿sid#order#text\r\n1.1#1#One\r\n\r\n1.1#2#Two\r\n';
  const edited = updateItem(file, text, '1.1:2', { text: 'Second' });
  assert.equal(edited, '﻿sid#order#text\r\n1.1#1#One\r\n\r\n1.1#2#Second\r\n');
  assert.equal(readItems(file, edited).items[1].label, '1.1 #2');
  assert.throws(() => readItems({ path: 'book/test/audio/catalog.csv', contract: null }, text), /no declared Content-Kit contract/);
});
