import { resolveRowsAvailability, STAGE_B_SUPPORTED_TEMPLATES } from './stage-b-availability.js';
import { STAGE_A_REGISTRY_HEADERS, validateStageARegistries, validateStageAExperienceShape } from './stage-a-registry.js';
// Content-Kit 4: shared file contracts and transaction planning. Callers own all I/O.
import { isLogicalMediaPath, normalizeMediaCatalog, safeMediaPath, validateBookManifest, validateDeckDescriptor } from './media-contract.js';
import { normalizeLanguageModel } from './language-model.js';
import { CONTENT_KIT_V4_VERSION } from './content-kit-v4-version.js';
import {
  AUDIO_CATALOG_HEADERS, AUDIO_CUE_HEADERS, AUDIO_CUE_PURPOSE_HEADERS, AUDIO_REGISTRY_HEADERS,
  CONTEMPLATION_CATALOG_HEADERS, CONTEMPLATION_MASTER_HEADERS, DECK_CATALOG_HEADERS, DECK_REGISTRY_HEADERS,
  ILLUSTRATION_CATALOG_HEADERS, ILLUSTRATION_METADATA_HEADERS, LOCALIZED_MASTER_HEADERS, CHAPTER_SOURCE_MASTER_HEADERS, CHAPTER_LOCALIZED_MASTER_HEADERS,
  MEDIA_COMPOSITION_HEADERS, SEQUENCE_HEADERS, SOURCE_MASTER_HEADERS, STRUCTURAL_VERSE_REGISTRY_HEADERS,
  VERSE_CATALOG_HEADERS, VERSE_LOCALIZED_REGISTRY_HEADERS, compositionHeaderRule, localizedRegistryHeaderRule
} from './player/collection-contracts.js';
import { decode, encode, parseCollectionTable } from './player/collection-data.js';
import { loadNavigationModel, validateNavigationModel, readNavigationModel, navigationModelCoverage } from './player/navigation-views.js';

export const KIT_API = 4;
export const KIT_VERSION = CONTENT_KIT_V4_VERSION;
// The browser bundle replaces this marker with a reproducible hash of its canonical sources.
export const KIT_BUILD = 'source';
const VERSE_LOCKED = Object.freeze(['cid', 'snum', 'sid']);
const FIELD_LABELS = Object.freeze({ cid: 'Chapter ID', snum: 'Verse number', sid: 'Verse ID', shloka_raw: 'Original shloka', shloka: 'Shloka', word_by_word: 'Word by word', transliteration: 'Transliteration', meaning: 'Meaning', word_by_word_meaning: 'Word-by-word meaning', chapter_name: 'Chapter name', alt_text: 'Alternative text', short_name: 'Short name', image_url: 'Image', audio_url: 'Audio', deck_url: 'Deck', content_url: 'Content file', collection_id: 'Collection ID', variant_id: 'Variant ID', contributor_id: 'Contributor ID', portrait_url: 'Portrait', json: 'JSON', path: 'Path', media_type: 'Media type' });
function fieldLabel(name) { return FIELD_LABELS[name] || String(name).replace(/_/g, ' ').replace(/^./, (value) => value.toUpperCase()); }
const MEDIA_EXTENSIONS = Object.freeze({ mp3: 'audio', m4a: 'audio', ogg: 'audio', opus: 'audio', wav: 'audio', png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', svg: 'image', mp4: 'video', webm: 'video', pdf: 'asset' });
const MEDIA_FILE_SIZE_LIMITS = Object.freeze({
  image: Object.freeze({ maxBytes: 5 * 1024 * 1024, mimeTypes: Object.freeze(['image/webp', 'image/png', 'image/jpeg', 'image/svg+xml', 'image/gif']) }),
  audio: Object.freeze({ maxBytes: 10 * 1024 * 1024, mimeTypes: Object.freeze(['audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/opus', 'audio/wav', 'audio/x-wav']) }),
  deck: Object.freeze({ maxBytes: 1024 * 1024, mimeTypes: Object.freeze(['application/json']) }),
  'acharya-portrait': Object.freeze({ maxBytes: 150 * 1024, mimeTypes: Object.freeze(['image/webp', 'image/png']) }),
  'experience-card': Object.freeze({ maxBytes: 250 * 1024, mimeTypes: Object.freeze(['image/webp', 'image/png', 'image/jpeg']) })
});
const collectionCaches = new WeakMap();
const experienceCaches = new WeakMap();
const inferredFieldType = (name) => name === 'json' ? 'json' : name === 'order' || name === 'position' || name.endsWith('_order') ? 'number' : name.endsWith('_ms') ? 'ms' : name === 'path' || name.endsWith('_url') ? 'media-path' : 'text';
const field = (type, options = {}) => Object.freeze({ type, required: options.required === true, ...options });
const fieldsFor = (headers, declarations = {}, required = []) => Object.fromEntries(headers.map((name) => [name, declarations[name] || field(inferredFieldType(name), { required: required.includes(name) })]));
const CONTENT_FIELDS = Object.freeze(Object.fromEntries(Object.entries({ 'source-master': ['shloka_raw', 'shloka', 'word_by_word', 'meaning', 'word_by_word_meaning'], 'localized-master': ['transliteration', 'meaning', 'word_by_word_meaning'], 'question-master': ['text'], 'illustration-metadata': ['alt_text', 'caption'], 'verse-details': ['name', 'short_name', 'description'], 'ck4-collection-metadata': ['title', 'short_name', 'description', 'attribution'], 'illustration-catalog': ['image_url'], 'audio-catalog': ['audio_url'], 'deck-catalog': ['deck_url'], 'book-chapter-names': ['name'] }).map(([id, fields]) => [id, Object.freeze(fields)])));
const csv = (id, role, headers, key, locked = key, extra = {}) => Object.freeze({ id, format: 'csv', role, contentModel: 'records', entityType: extra.entityType || role, contentFields: CONTENT_FIELDS[id] || null, headers: headers ? Object.freeze([...headers]) : undefined, headerRule: extra.headerRule, key: Object.freeze([...key]), locked: Object.freeze([...locked]), fields: headers ? Object.freeze({ ...fieldsFor(headers, extra.fields, key), ...(extra.fields || {}) }) : Object.freeze(extra.fields || {}), fieldPatterns: Object.freeze(extra.fieldPatterns || []), views: Object.freeze(extra.views || []), references: Object.freeze(extra.references || []), editable: extra.editable !== false, generated: extra.generated === true });
const json = (id, role, { editable = true, generated = false, references = [], contentModel = 'single', entityType = role } = {}) => Object.freeze({ id, format: 'json', role, contentModel, entityType, key: Object.freeze(['path']), locked: Object.freeze([]), fields: Object.freeze({ json: Object.freeze({ type: 'json' }) }), views: Object.freeze([]), references: Object.freeze(references), editable, generated });

const CONTRACTS = Object.freeze({
  'platform-products': csv('platform-products', 'registry', STAGE_A_REGISTRY_HEADERS.products, ['product_id'], undefined, { editable: false }),
  'platform-product-books': csv('platform-product-books', 'registry', STAGE_A_REGISTRY_HEADERS.product_books, ['product_id', 'book_id'], undefined, { editable: false }),
  'platform-book-experiences': csv('platform-book-experiences', 'registry', STAGE_A_REGISTRY_HEADERS.book_experiences, ['book_id', 'experience_id'], undefined, { editable: false, headerRule: 'platform-book-experiences', fields: { card_image_url: field('media-path') } }),
  'platform-product-book-experiences': csv('platform-product-book-experiences', 'registry', ['product_id', 'book_id', 'experience_id', 'enabled'], ['product_id', 'book_id', 'experience_id'], undefined, { editable: false }),
  'platform-product-names': csv('platform-product-names', 'metadata', STAGE_A_REGISTRY_HEADERS.product_names, ['product_id'], ['product_id', 'description']),
  'platform-book-names': csv('platform-book-names', 'metadata', STAGE_A_REGISTRY_HEADERS.book_names, ['book_id'], ['book_id', 'description']),
  'platform-experience-names': csv('platform-experience-names', 'metadata', STAGE_A_REGISTRY_HEADERS.experience_names, ['book_id', 'experience_id'], ['book_id', 'experience_id', 'kicker', 'note', 'description', 'features']),
  'platform-experience-config': json('platform-experience-config', 'experience', { editable: false }),
  'navigation-views': csv('navigation-views', 'navigation', ['view_id', 'order', 'enabled', 'type', 'sequence'], ['view_id'], ['view_id'], { fields: { view_id: field('text', { required: true }), order: field('number', { required: true }), enabled: field('enum', { required: true, values: ['true', 'false'] }), type: field('enum', { required: true, values: ['chapter', 'grouped'] }), sequence: field('media-path', { required: true }) }, references: [{ field: 'sequence', target: 'file' }] }),
  'navigation-view-names': csv('navigation-view-names', 'navigation', ['view_id', 'name'], ['view_id'], ['view_id'], { fields: { name: field('text', { required: true }) } }),
  'navigation-groups': csv('navigation-groups', 'navigation', ['view_id', 'group_id', 'parent_id', 'chapter'], ['view_id', 'group_id']),
  'navigation-group-names': csv('navigation-group-names', 'navigation', ['view_id', 'group_id', 'name'], ['view_id', 'group_id'], undefined, { fields: { name: field('text', { required: true }) } }),
  'navigation-sequence': csv('navigation-sequence', 'navigation', ['position', 'group_id', 'sid', 'role'], ['position'], ['position'], { fields: { position: field('number', { required: true }), group_id: field('text', { required: true }), sid: field('text', { required: true }), role: field('enum', { values: ['', 'anchor', 'power'] }) }, references: [{ field: 'sid', target: 'verse' }] }),
  'book-chapters': csv('book-chapters', 'registry', ['cid', 'order'], ['cid'], ['cid'], { fields: { cid: field('text', { required: true }), order: field('number', { required: true }) } }),
  'book-chapter-names': csv('book-chapter-names', 'registry', ['cid', 'name'], ['cid'], ['cid'], { fields: { cid: field('text', { required: true }), name: field('text', { required: true }) } }),
  'ck4-collection-registry': csv('ck4-collection-registry', 'registry', ['collection_id', 'contributors', 'license', 'source'], ['collection_id']),
  'ck4-defaults-registry': csv('ck4-defaults-registry', 'registry', ['collection_id', 'part', 'default_variant_id'], ['collection_id', 'part']),
  'ck4-variant-registry': csv('ck4-variant-registry', 'registry', null, ['collection_id', 'variant_id'], ['collection_id', 'variant_id']),
  'ck4-collection-metadata': csv('ck4-collection-metadata', 'metadata', ['collection_id', 'title', 'short_name', 'description', 'attribution'], ['collection_id']),
  'ck4-contributors-registry': csv('ck4-contributors-registry', 'registry', null, ['contributor_id'], ['contributor_id'], { headerRule: 'contributors', fields: { contributor_id: field('text', { required: true }), name: field('text', { required: true }), roles: field('text', { required: true }), portrait_url: field('media-path', { required: false }) } }),
  'ck4-cue-purposes-registry': csv('ck4-cue-purposes-registry', 'registry', ['cue_id', 'language', 'purpose', 'description'], ['cue_id', 'language']),
  'ck4-languages-registry': csv('ck4-languages-registry', 'registry', ['language_id', 'native_name', 'english_name', 'script'], ['language_id']),
  'runtime-verse-registry': csv('runtime-verse-registry', 'runtime', STRUCTURAL_VERSE_REGISTRY_HEADERS, ['collection_id'], undefined, { fields: { path: field('text') }, editable: false, generated: true }),
  'runtime-verse-details': csv('runtime-verse-details', 'runtime', VERSE_LOCALIZED_REGISTRY_HEADERS, ['collection_id'], undefined, { editable: false, generated: true }),
  'runtime-audio-registry': csv('runtime-audio-registry', 'runtime', AUDIO_REGISTRY_HEADERS, ['collection_id'], undefined, { editable: false, generated: true }),
  'runtime-image-registry': csv('runtime-image-registry', 'runtime', null, ['collection_id'], ['collection_id'], { headerRule: 'localized-images', editable: false, generated: true }),
  'runtime-text-registry': csv('runtime-text-registry', 'runtime', null, ['collection_id'], ['collection_id'], { headerRule: 'localized-text', editable: false, generated: true }),
  'runtime-deck-registry': csv('runtime-deck-registry', 'runtime', DECK_REGISTRY_HEADERS, ['collection_id'], undefined, { editable: false, generated: true }),
  'source-master': csv('source-master', 'master', CHAPTER_SOURCE_MASTER_HEADERS, ['sid'], VERSE_LOCKED, { entityType: 'verse', views: ['chapters'], fields: { shloka_raw: field('multiline'), shloka: field('multiline'), word_by_word: field('multiline'), meaning: field('multiline'), word_by_word_meaning: field('multiline') } }),
  'localized-master': csv('localized-master', 'master', CHAPTER_LOCALIZED_MASTER_HEADERS, ['sid'], VERSE_LOCKED, { entityType: 'verse', views: ['chapters'], fields: { transliteration: field('multiline'), meaning: field('multiline'), word_by_word_meaning: field('multiline') } }),
  'verse-details': csv('verse-details', 'details', VERSE_LOCALIZED_REGISTRY_HEADERS, ['collection_id']),
  'verse-catalog': csv('verse-catalog', 'catalog', VERSE_CATALOG_HEADERS, ['language', 'content_type'], undefined, { references: [{ field: 'content_url', target: 'file' }] }),
  'verse-registry': csv('verse-registry', 'registry', STRUCTURAL_VERSE_REGISTRY_HEADERS, ['collection_id'], undefined, { fields: { path: field('text') }, references: [{ field: 'catalog_url', target: 'file' }] }),
  'audio-registry': csv('audio-registry', 'registry', AUDIO_REGISTRY_HEADERS, ['collection_id'], undefined, { references: ['catalog_url', 'cue_purpose_url', 'cue_url'].map((field) => ({ field, target: 'file' })) }),
  'image-registry': csv('image-registry', 'registry', null, ['collection_id'], ['collection_id'], { headerRule: 'localized-images', fields: { collection_id: field('text', { required: true }), title: field('text'), catalog_url: field('media-path', { required: true }) }, fieldPatterns: [{ pattern: '^metadata_[a-z0-9-]+_url$', declaration: field('media-path') }], references: [{ field: 'catalog_url', target: 'file' }, { fieldPattern: '^metadata_[a-z0-9-]+_url$', target: 'file' }] }),
  'deck-registry': csv('deck-registry', 'registry', DECK_REGISTRY_HEADERS, ['collection_id'], undefined, { references: [{ field: 'catalog_url', target: 'file' }] }),
  'text-registry': csv('text-registry', 'registry', null, ['collection_id'], ['collection_id'], { headerRule: 'localized-text', fields: { collection_id: field('text', { required: true }), title: field('text'), catalog_url: field('media-path', { required: true }) }, fieldPatterns: [{ pattern: '^master_[a-z0-9-]+_url$', declaration: field('media-path') }], references: [{ field: 'catalog_url', target: 'file' }, { fieldPattern: '^master_[a-z0-9-]+_url$', target: 'file' }] }),
  'audio-catalog': csv('audio-catalog', 'media-catalog', AUDIO_CATALOG_HEADERS, ['sid', 'order'], undefined, { references: [{ field: 'audio_url', target: 'asset' }] }),
  'audio-cues': csv('audio-cues', 'cues', AUDIO_CUE_HEADERS, ['sid', 'asset_order', 'cue_order'], undefined, { references: [{ fields: ['sid', 'asset_order'], target: 'audio-catalog' }, { field: 'cue_id', target: 'audio-cue-purposes' }] }),
  'audio-cue-purposes': csv('audio-cue-purposes', 'cue-purposes', AUDIO_CUE_PURPOSE_HEADERS, ['cue_id', 'language'], undefined, { fields: { description: field('multiline') } }),
  'deck-catalog': csv('deck-catalog', 'media-catalog', DECK_CATALOG_HEADERS, ['sid', 'order'], undefined, { references: [{ field: 'deck_url', target: 'file' }] }),
  'illustration-catalog': csv('illustration-catalog', 'media-catalog', ILLUSTRATION_CATALOG_HEADERS, ['sid', 'order'], undefined, { references: [{ field: 'image_url', target: 'asset' }] }),
  'illustration-metadata': csv('illustration-metadata', 'details', ILLUSTRATION_METADATA_HEADERS, ['sid', 'order'], undefined, { fields: { alt_text: field('multiline'), caption: field('multiline', { required: false }) } }),
  'question-catalog': csv('question-catalog', 'media-catalog', CONTEMPLATION_CATALOG_HEADERS, ['sid', 'order']),
  'question-master': csv('question-master', 'details', CONTEMPLATION_MASTER_HEADERS, ['sid', 'order'], undefined, { fields: { text: field('multiline') } }),
  sequence: csv('sequence', 'sequence', SEQUENCE_HEADERS, ['position'], ['position', 'cid', 'snum', 'sid'], { references: [{ field: 'sid', target: 'verse' }] }),
  'media-composition': csv('media-composition', 'composition', MEDIA_COMPOSITION_HEADERS, ['sid', 'order'], ['cid', 'snum', 'sid', 'order'], { references: [{ fields: ['media_type', 'collection', 'asset_order'], target: 'collection-item' }, { field: 'sid', target: 'verse' }] }),
  composition: csv('composition', 'composition', null, ['sid'], ['cid', 'snum', 'sid'], { headerRule: 'composition', references: [{ fieldPattern: '_collection$', pairedFieldPattern: '_order$', target: 'collection-item' }, { field: 'sid', target: 'verse' }] }),
  'media-segments': csv('media-segments', 'segments', ['segment', 'media_hash', 'start_ms', 'end_ms', 'slide_id', 'sid', 'cue_id'], ['segment'], undefined, { entityType: 'media-segment', fields: { segment: field('number', { required: true }), media_hash: field('hash', { required: true }), start_ms: field('ms'), end_ms: field('ms'), slide_id: field('text'), sid: field('semantic-reference'), cue_id: field('semantic-reference') } }),
  deck: json('deck', 'deck'), manifest: json('manifest', 'manifest', { editable: false, generated: true, references: [{ jsonPath: 'files[].path', target: 'file' }] }), 'media-catalog': json('media-catalog', 'media-catalog', { editable: false, generated: true, references: [{ jsonPath: 'books[].manifest', target: 'manifest' }] }),
  asset: Object.freeze({ id: 'asset', format: 'asset', role: 'asset', contentModel: 'single', entityType: 'asset', key: Object.freeze(['path']), locked: Object.freeze(['path']), fields: Object.freeze({ path: field('media-path'), media_type: field('enum') }), views: Object.freeze([]), references: Object.freeze([]), editable: false, generated: false })
});
const contributorRegistryHeaderRule = (headers) => {
  const required = ['contributor_id', 'name', 'roles'];
  return required.every((field, index) => headers[index] === field)
    && (headers.length === required.length || (headers.length === required.length + 1 && headers[3] === 'portrait_url'));
};
const headerMatchesEither = (legacy, current) => (headers) => [legacy, current].some((expected) => headers.join('#') === expected.join('#'));
const HEADER_RULES = Object.freeze({ 'platform-book-experiences': headerMatchesEither(STAGE_A_REGISTRY_HEADERS.book_experiences, ['book_id','experience_id','template_id','order','card_image_url']), composition: compositionHeaderRule, contributors: contributorRegistryHeaderRule, 'source-master': headerMatchesEither(SOURCE_MASTER_HEADERS, CHAPTER_SOURCE_MASTER_HEADERS), 'localized-master': headerMatchesEither(LOCALIZED_MASTER_HEADERS, CHAPTER_LOCALIZED_MASTER_HEADERS), 'localized-images': localizedRegistryHeaderRule('images'), 'localized-text': localizedRegistryHeaderRule('text') });
export function describe() { return Object.freeze({ api: KIT_API, version: KIT_VERSION, build: KIT_BUILD, contracts: CONTRACTS, fieldLabels: FIELD_LABELS, mediaFileSizeLimits: MEDIA_FILE_SIZE_LIMITS }); }
export function checkMediaFileSize({ use, mimeType, sizeBytes } = {}) {
  const policy = MEDIA_FILE_SIZE_LIMITS[use];
  if (!Object.hasOwn(MEDIA_FILE_SIZE_LIMITS, use)) return Object.freeze({ ok: false, code: 'unknown_use', message: 'A supported file use is required.' });
  if (!policy.mimeTypes.includes(mimeType)) return Object.freeze({ ok: false, code: 'unsupported_mime_type', message: `Unsupported MIME type for ${use}.` });
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 0) return Object.freeze({ ok: false, code: 'invalid_size', message: 'File size must be a non-negative integer number of bytes.' });
  if (sizeBytes > policy.maxBytes) return Object.freeze({ ok: false, code: 'file_too_large', message: `File exceeds the ${policy.maxBytes}-byte limit for ${use}.`, maxBytes: policy.maxBytes, sizeBytes });
  return Object.freeze({ ok: true, maxBytes: policy.maxBytes, sizeBytes });
}
function kitError(message, details = {}) { return Object.assign(new Error(message), details); }
function manifestPaths(manifest) { return (manifest.files || []).map((entry) => safeMediaPath(typeof entry === 'string' ? entry : entry.path)); }
function parseKitVersion(version) {
  const match = String(version || '').match(/^(?<major>\d+)\.(?<minor>\d{8}-\d{6})$/);
  if (!match) throw kitError(`Invalid Content-Kit version ${version || '(empty)'}.`, { code: 'INVALID_KIT_VERSION' });
  return { major: Number(match.groups.major), minor: match.groups.minor };
}
function compareKitVersions(left, right) {
  const a = parseKitVersion(left); const b = parseKitVersion(right);
  return a.major === b.major ? a.minor.localeCompare(b.minor) : a.major - b.major;
}

function contractFor(file) { const contract = CONTRACTS[file?.contract]; if (!contract) throw kitError(`${file?.path || 'This file'} has no declared Content-Kit contract.`, { path: file?.path }); return contract; }
function expectedHeaders(contract) { return HEADER_RULES[contract.id] || HEADER_RULES[contract.headerRule] || contract.headers; }
function fieldDeclaration(contract, name) { return contract.fields[name] || contract.fieldPatterns?.find((entry) => new RegExp(entry.pattern).test(name))?.declaration || field('text'); }
function fileEditable(file, contract) { return contract.editable && !contract.generated && file?.editable !== false && file?.generated !== true && !String(file?.path || '').includes('/runtime/'); }
function keyOf(contract, row) { const key = contract.id === 'composition' && row.order ? ['sid', 'order'] : contract.key; return key.map((field) => row[field]).join(':'); }
function labelOf(contract, row) { return (contract.key.includes('order') || (contract.id === 'composition' && row.order)) ? `${row.sid} #${row.order}` : keyOf(contract, row); }
function linesOf(text) { const source = String(text ?? ''); const bom = source.startsWith('\uFEFF') ? '\uFEFF' : ''; const parts = source.slice(bom.length).split(/(\r\n|\n|\r)/); const lines = []; for (let index = 0; index < parts.length; index += 2) lines.push({ text: parts[index], end: parts[index + 1] || '' }); const nonempty = lines.map((line, index) => line.text.length ? index : -1).filter((index) => index >= 0); return { bom, lines, headerLine: nonempty[0], rowLines: nonempty.slice(1) }; }
function parseCsv(file, contract, text) { try { return parseCollectionTable(text, expectedHeaders(contract), file.path); } catch (error) { throw kitError(error.message, { path: file.path }); } }

export function listProducts(workspace = globalThis.__MYGITA_LOCAL_WORKSPACE__) {
  if (!Array.isArray(workspace?.products)) throw kitError('The MyGita local workspace is not loaded.');
  return [...workspace.products].sort((a, b) => Number(a.order || 0) - Number(b.order || 0)).map((product) => { const config = product.config || {}; const problems = []; const bookIds = []; for (const experience of config.experiences || []) { const listed = Array.isArray(experience.bookIds) && experience.bookIds.length ? experience.bookIds : []; if (experience.bookId && listed.length && !listed.includes(experience.bookId)) problems.push({ message: `Experience ${experience.id} names book ${experience.bookId} outside its bookIds.` }); for (const id of listed.length ? listed : [experience.bookId].filter(Boolean)) if (!bookIds.includes(id)) bookIds.push(id); } let languages = null; try { languages = normalizeLanguageModel(config.languages); } catch (error) { problems.push({ message: error.message }); } return Object.freeze({ id: product.id, path: product.path, name: String(config.name || product.id), metadata: product.metadata || {}, bookIds: Object.freeze(bookIds), languages, experiences: Object.freeze(config.experiences || []), productText: product.productText || {}, problems: Object.freeze(problems) }); });
}

// Stage A reads only the root-hashed registry files; they do not open book
// manifests or inventories, which keeps these reads suitable for Home.
async function stageAHash(text) {
  if (!globalThis.crypto?.subtle) throw kitError('SHA-256 is unavailable for product configuration.', { code: 'hash_unavailable' });
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, '0')).join('');
}
async function stageARows(media, reference, contractId) {
  if (!reference || typeof reference !== 'object' || Object.keys(reference).some((key) => !['path', 'hash'].includes(key))) throw kitError('Invalid product configuration file reference.', { code: 'invalid_reference' });
  const path = safeMediaPath(reference.path);
  if (!/^[a-f0-9]{64}$/.test(String(reference.hash || ''))) throw kitError(`Invalid product configuration hash for ${path}.`, { code: 'invalid_hash', path });
  const text = await media.readText(path);
  if (typeof text !== 'string' || await stageAHash(text) !== reference.hash) throw kitError(`Product configuration hash mismatch for ${path}.`, { code: 'hash_mismatch', path });
  const file = { path, contract: contractId }; const problems = checkFile(file, text);
  if (problems.length) throw kitError(problems[0].message, { code: 'invalid_configuration', path, problems });
  const table = parseCsv(file, CONTRACTS[contractId], text);
  if (contractId === 'platform-book-experiences') {
    const expected = media?.catalog?.product_config?.schema_version === 2 ? ['book_id', 'experience_id', 'template_id', 'order', 'card_image_url'] : STAGE_A_REGISTRY_HEADERS.book_experiences;
    if (table.headers.join('#') !== expected.join('#')) throw kitError('Book experience headers do not match the product configuration version.', { code: 'invalid_configuration', path });
  }
  return table.rows;
}
function stageAConfig(media) {
  const config = media?.catalog?.product_config;
  if (!config) return null;
  const keys = ['schema_version', 'products', 'product_books', 'book_experiences', 'product_names', 'book_names', 'experience_names', ...(config.schema_version === 2 ? ['product_book_experiences', 'card_image_hashes'] : [])];
  if (![1, 2].includes(config.schema_version) || Object.keys(config).some((key) => !keys.includes(key))) throw kitError('Invalid product configuration declaration.', { code: 'invalid_configuration', path: 'catalog.json' });
  return config;
}
async function stageANames(media, config, group, contract, language, keys, fields) {
  const declared = config[group] || {}; const requested = declared[stageALanguageDiagnostics(media, language).length ? 'en' : language]; const english = declared.en;
  if (!english) throw kitError(`Missing English ${group} registry.`, { code: 'invalid_configuration', path: 'catalog.json' });
  const fallback = await stageARows(media, english, contract);
  const localized = requested && requested.path !== english.path ? await stageARows(media, requested, contract) : (requested ? fallback : []);
  const rowKey = (row) => keys.map((key) => row[key]).join('\u0000');
  const byKey = new Map(localized.map((row) => [rowKey(row), row]));
  const enByKey = new Map(fallback.map((row) => [rowKey(row), row]));
  return (row) => {
    const preferred = byKey.get(rowKey(row)) || {}; const en = enByKey.get(rowKey(row)) || {};
    return Object.fromEntries(fields.map((field) => [field, preferred[field] || en[field] || (field === 'name' ? row[keys.at(-1)] : '')]));
  };
}
function stageALanguageDiagnostics(media, language) {
  const rows = media.registries?.languages?.rows;
  if (!Array.isArray(rows) || rows.some((row) => row.language_id === language)) return Object.freeze([]);
  return Object.freeze([{ code: 'unknown_language', language, message: `Unknown language ${language}; using English.` }]);
}
function stageAEnabled(row, includeDisabled) { return includeDisabled || row.enabled === 'true'; }
function stageAOrder(rows) { return rows.sort((a, b) => Number(a.order) - Number(b.order)); }
export const SUPPORTED_PLAYER_TEMPLATES = STAGE_B_SUPPORTED_TEMPLATES;

export async function resolveProductAvailability(media, { productId, supportedTemplates = SUPPORTED_PLAYER_TEMPLATES } = {}) {
  const config = stageAConfig(media);
  if (!config) throw kitError('Product configuration is missing.', { code: 'invalid_configuration' });
  const [products, links, definitions, associations] = await Promise.all([
    stageARows(media, config.products, 'platform-products'),
    stageARows(media, config.product_books, 'platform-product-books'),
    stageARows(media, config.book_experiences, 'platform-book-experiences'),
    config.schema_version === 2 ? stageARows(media, config.product_book_experiences, 'platform-product-book-experiences') : Promise.resolve(null)
  ]);
  return resolveRowsAvailability({ products, links, definitions, associations, productId, supportedTemplates });
}

export async function listMediaProducts(media, { language = 'en', includeDisabled = false } = {}) {
  const config = stageAConfig(media); if (!config) return [];
  if (config.schema_version === 2) {
    const [rows, links, name] = await Promise.all([stageARows(media, config.products, 'platform-products'), stageARows(media, config.product_books, 'platform-product-books'), stageANames(media, config, 'product_names', 'platform-product-names', language, ['product_id'], ['name', 'short_name', 'description'])]);
    const items = await Promise.all(stageAOrder(rows).map(async (row) => { const resolved = await resolveProductAvailability(media, { productId: row.product_id }); const books = resolved.books.filter((book) => includeDisabled || book.available).map((book) => { const link = links.find((entry) => entry.product_id === row.product_id && entry.book_id === book.bookId); return Object.freeze({ ...book, ...link }); }); return Object.freeze({ ...resolved, ...row, ...name(row), books: Object.freeze(books), diagnostics: stageALanguageDiagnostics(media, language) }); }));
    return items.filter((row) => includeDisabled || row.available);
  }
  const [rows, links, name] = await Promise.all([stageARows(media, config.products, 'platform-products'), stageARows(media, config.product_books, 'platform-product-books'), stageANames(media, config, 'product_names', 'platform-product-names', language, ['product_id'], ['name', 'short_name', 'description'])]);
  return Promise.all(stageAOrder(rows.filter((row) => stageAEnabled(row, includeDisabled))).map(async (row) => { const availability = await resolveProductAvailability(media, { productId: row.product_id }); return Object.freeze({ ...row, ...name(row), available: availability.available, reason: availability.reason, configured: availability.configured, resolved: availability.resolved, books: Object.freeze(stageAOrder(links.filter((link) => link.product_id === row.product_id && stageAEnabled(link, includeDisabled)).map((link) => ({ ...link })))), diagnostics: stageALanguageDiagnostics(media, language) }); }));
}
export async function listMediaBooks(media, productId, { language = 'en', includeDisabled = false } = {}) {
  const config = stageAConfig(media); if (!config) return [];
  if (config.schema_version === 2) {
    const [resolved, links, definitions, name] = await Promise.all([resolveProductAvailability(media, { productId }), stageARows(media, config.product_books, 'platform-product-books'), stageARows(media, config.book_experiences, 'platform-book-experiences'), stageANames(media, config, 'book_names', 'platform-book-names', language, ['book_id'], ['name', 'short_name', 'description'])]);
    return resolved.books.filter((book) => includeDisabled || book.available).map((book) => { const row = links.find((item) => item.product_id === productId && item.book_id === book.bookId); const experiences = book.experiences.filter((entry) => includeDisabled || entry.available).map((entry) => { const definition = definitions.find((item) => item.book_id === book.bookId && item.experience_id === entry.experienceId); return Object.freeze({ ...entry, ...definition, enabled: entry.enabled === null ? null : String(entry.enabled) }); }); return Object.freeze({ ...book, ...row, ...name(row), book_id: book.bookId, experiences: Object.freeze(experiences), diagnostics: stageALanguageDiagnostics(media, language) }); });
  }
  const [products, links, experiences, name] = await Promise.all([stageARows(media, config.products, 'platform-products'), stageARows(media, config.product_books, 'platform-product-books'), stageARows(media, config.book_experiences, 'platform-book-experiences'), stageANames(media, config, 'book_names', 'platform-book-names', language, ['book_id'], ['name', 'short_name', 'description'])]);
  if (!products.some((row) => row.product_id === productId)) throw kitError(`Unknown product ${productId}.`, { code: 'unknown_product', productId });
  const availability = await resolveProductAvailability(media, { productId });
  return stageAOrder(links.filter((row) => row.product_id === productId && stageAEnabled(row, includeDisabled))).map((row) => { const state = availability.books.find((book) => book.bookId === row.book_id); return Object.freeze({ ...row, ...name(row), available: state?.available ?? false, reason: state?.reason || [], experiences: Object.freeze(stageAOrder(experiences.filter((item) => item.book_id === row.book_id && stageAEnabled(item, includeDisabled)).map((item) => ({ ...item })))), diagnostics: stageALanguageDiagnostics(media, language) }); });
}
export async function listMediaExperiences(media, { productId, bookId, language = 'en', includeDisabled = false } = {}) {
  const config = stageAConfig(media); if (!config) return [];
  if (config.schema_version === 2) {
    const [resolved, rows, name] = await Promise.all([resolveProductAvailability(media, { productId }), stageARows(media, config.book_experiences, 'platform-book-experiences'), stageANames(media, config, 'experience_names', 'platform-experience-names', language, ['book_id', 'experience_id'], ['name', 'kicker', 'note', 'description', 'features'])]);
    const book = resolved.books.find((item) => item.bookId === bookId);
    if (!book) throw kitError(`Book ${bookId} is not associated with product ${productId}.`, { code: 'unknown_product_book', productId, bookId });
    return book.experiences.filter((entry) => includeDisabled || entry.available).map((entry) => { const row = rows.find((item) => item.book_id === bookId && item.experience_id === entry.experienceId); return Object.freeze({ ...entry, ...row, ...name(row), enabled: entry.enabled === null ? null : String(entry.enabled), product_id: productId, diagnostics: stageALanguageDiagnostics(media, language) }); });
  }
  const books = await listMediaBooks(media, productId, { language, includeDisabled });
  if (!books.some((book) => book.book_id === bookId)) throw kitError(`Book ${bookId} is not associated with product ${productId}.`, { code: 'unknown_product_book', productId, bookId });
  const [rows, name] = await Promise.all([stageARows(media, config.book_experiences, 'platform-book-experiences'), stageANames(media, config, 'experience_names', 'platform-experience-names', language, ['book_id', 'experience_id'], ['name', 'kicker', 'note', 'description', 'features'])]);
  const availability = await resolveProductAvailability(media, { productId });
  return stageAOrder(rows.filter((row) => row.book_id === bookId && stageAEnabled(row, includeDisabled))).map((row) => { const state = availability.books.find((book) => book.bookId === bookId)?.experiences.find((entry) => entry.experienceId === row.experience_id); return Object.freeze({ ...row, ...name(row), product_id: productId, available: state?.available ?? false, supported: state?.supported ?? false, reason: state?.reason || [], diagnostics: stageALanguageDiagnostics(media, language) }); });
}

async function readMediaExperienceDefinition(media, bookId, experienceId) {
  const book = media.books?.find((entry) => entry.id === bookId);
  const declaration = book?.manifest?.experiences?.find((entry) => typeof entry === 'object' && entry.id === experienceId);
  const path = safeMediaPath(declaration?.configuration);
  const manifestEntry = book.manifest.files?.find((entry) => typeof entry === 'object' && entry.path === path);
  const file = media.fileIndex?.get(path);
  if (!manifestEntry?.hash || !file || file.contract !== 'platform-experience-config' || file.hash !== manifestEntry.hash) throw kitError(`Experience configuration ${path} is not consistently declared.`, { code: 'invalid_configuration', path });
  const text = await media.readText(path);
  if (typeof text !== 'string' || await stageAHash(text) !== file.hash) throw kitError(`Experience configuration hash mismatch for ${path}.`, { code: 'hash_mismatch', path });
  let configuration; try { configuration = JSON.parse(text); } catch (_) { throw kitError(`Invalid JSON in ${path}.`, { code: 'invalid_configuration', path }); }
  validateStageAExperienceShape(configuration, path);
  if (configuration.id !== experienceId) throw kitError(`Experience configuration identity does not match ${bookId}/${experienceId}.`, { code: 'invalid_configuration', path });
  return Object.freeze({ configuration: Object.freeze(configuration), bindings: Object.freeze(configuration.bindings || {}), resources: Object.freeze(configuration.resources || {}), path });
}


export async function readMediaExperience(media, { productId, bookId, experienceId } = {}) {
  const experiences = await listMediaExperiences(media, { productId, bookId, includeDisabled: true });
  const experience = experiences.find((entry) => entry.experience_id === experienceId);
  if (!experience || (media.catalog?.product_config?.schema_version === 2 && experience.enabled === null)) throw kitError(`Unknown experience ${bookId}/${experienceId}.`, { code: 'unknown_experience', bookId, experienceId });
  return Object.freeze({ ...experience, ...await readMediaExperienceDefinition(media, bookId, experienceId) });
}

export async function validateProductConfiguration(media, { capabilities = null } = {}) {
  const blocking = []; const warnings = [];
  const add = (message, details = {}) => blocking.push(Object.freeze({ ...details, code: details.code || 'invalid_configuration', path: details.path || 'catalog.json', message }));
  let config; try { config = stageAConfig(media); } catch (error) { add(error.message, { code: error.code, path: error.path }); return { blocking, warnings }; }
  if (!config) return { blocking, warnings };
  const read = async (reference, contract) => {
    try {
      const file = media.fileIndex?.get(reference?.path);
      if (!file || file.contract !== contract || file.hash !== reference.hash) throw kitError(`Registry ${reference?.path || '(missing)'} is not correctly inventoried.`, { code: 'invalid_inventory', path: reference?.path });
      return await stageARows(media, reference, contract);
    } catch (error) { add(error.message, { code: error.code, path: error.path }); return []; }
  };
  const [products, links, experiences] = await Promise.all([read(config.products, 'platform-products'), read(config.product_books, 'platform-product-books'), read(config.book_experiences, 'platform-book-experiences')]);
  if (config.schema_version === 2) await read(config.product_book_experiences, 'platform-product-book-experiences');
  const rootFiles = new Map();
  const gather = async (value) => { if (!value || typeof value !== 'object') return; if (value.path) { try { rootFiles.set(value.path, await media.readText(value.path)); } catch (_) {} return; } for (const child of Object.values(value)) await gather(child); };
  await gather(config);
  const registryValidation = validateStageARegistries({ catalog: media.catalog, files: rootFiles });
  warnings.push(...registryValidation.warnings);
  const registryProblems = registryValidation.blocking;
  for (const problem of registryProblems) if (!blocking.some((existing) => existing.path === problem.path && ['invalid_inventory', 'hash_mismatch'].includes(existing.code))) blocking.push(problem);
  if (config.schema_version === 2) {
    const hashes = config.card_image_hashes;
    if (!hashes || typeof hashes !== 'object' || Array.isArray(hashes)) add('Card image hashes must be an object.', { path: 'catalog.json', field: 'card_image_hashes' });
    else {
      for (const row of experiences) {
        const path = row.card_image_url;
        if (!path) continue;
        try { if (!safeMediaPath(path).startsWith('image/')) throw new Error('Experience card must use an image path.'); } catch (error) { add(error.message, { path, field: 'card_image_url' }); continue; }
        const file = media.fileIndex?.get(path); const declared = hashes[path];
        if (!file || file.contract !== 'asset') { add('Experience card is not inventoried as an asset.', { path }); continue; }
        if (!/^[a-f0-9]{64}$/.test(String(declared || '')) || declared !== file.hash) add('Experience card hash does not match inventory.', { path });
        const sizeCheck = checkMediaFileSize({ use: 'experience-card', mimeType: file.mime_type, sizeBytes: file.size });
        if (!sizeCheck.ok) add(sizeCheck.message, { path, code: sizeCheck.code });
      }
      for (const [path, hash] of Object.entries(hashes)) if (!path.startsWith('image/') || !/^[a-f0-9]{64}$/.test(String(hash))) add('Invalid experience card hash mapping.', { path });
    }
  }
  const languages = new Set((media.registries?.languages?.rows || []).map((row) => row.language_id));
  const books = new Set((media.catalog.books || []).map((row) => row.book_id));
  if (!languages.size) add('Language registry is missing or empty.', { path: media.registries?.languages?.path || 'catalog.json' });
  for (const row of experiences) {
    if (capabilities?.templates && !capabilities.templates.includes(row.template_id)) warnings.push(Object.freeze({ code: 'unsupported_template', path: config.book_experiences?.path, row: `${row.book_id}:${row.experience_id}`, message: `Update app to use ${row.template_id}.` }));
    const book = media.books?.find((item) => item.id === row.book_id);
    if (book?.manifest && !book.manifest.experiences?.some((item) => typeof item === 'object' && item.id === row.experience_id && item.configuration)) add('Registry and book manifest experiences do not agree.', { path: book.manifestPath, row: row.experience_id });
  }
  for (const book of media.books || []) {
    if (!book.manifest) { add('Book manifest is unavailable.', { path: book.manifestPath }); continue; }
    const declared = (book.manifest.experiences || []).map((item) => typeof item === 'object' ? item.id : item);
    const configured = experiences.filter((item) => item.book_id === book.id).map((item) => item.experience_id);
    if (declared.some((id) => !configured.includes(id)) || configured.some((id) => !declared.includes(id))) add('Registry and book manifest experiences do not agree.', { path: book.manifestPath });
    for (const entry of experiences.filter((item) => item.book_id === book.id)) {
      const product = links.find((item) => item.book_id === book.id);
      if (!product) { add(`No product references book ${book.id}.`, { path: config.product_books?.path }); continue; }
      try {
        const result = config.schema_version === 2 ? await readMediaExperienceDefinition(media, book.id, entry.experience_id) : await readMediaExperience(media, { productId: product.product_id, bookId: book.id, experienceId: entry.experience_id });
        for (const language of result.configuration.languages) if (!languages.has(language)) add(`Unknown language ${language}.`, { path: result.path, field: 'languages', book_id: book.id, experience_id: entry.experience_id });
        if (Array.isArray(book.manifest.collections)) {
          const available = await collections(media, book.id);
          const config = result.configuration;
          if (!available.some((item) => item.content_type === 'verse' && item.collection_id === config.verseCollection)) add(`Unknown verse collection ${config.verseCollection}.`, { path: result.path, field: 'verseCollection' });
          for (const [slot, binding] of Object.entries(config.bindings || {})) {
            const candidates = [binding.collection, ...(binding.collections || [])].filter(Boolean).map((id) => id === '$book' ? book.id : id);
            if (!binding.contentType || !binding.part) add(`Binding ${slot} requires contentType and part.`, { path: result.path, field: `bindings.${slot}` });
            for (const id of candidates) {
              const match = available.find((item) => item.content_type === binding.contentType && item.collection_id === id);
              if (!match || !match.parts[binding.part]) add(`Binding ${slot} references unknown ${binding.contentType}/${id}/${binding.part}.`, { path: result.path, field: `bindings.${slot}` });
            }
            if (binding.resource && !Object.hasOwn(config.resources || {}, binding.resource)) add(`Binding ${slot} references an unknown resource.`, { path: result.path, field: `bindings.${slot}.resource` });
          }
          for (const [name, fallback] of Object.entries(config.fallbacks || {})) {
            const collection = available.find((item) => item.collection_id === fallback.collection);
            const key = fallback.order ? `${fallback.sid}:${fallback.order}` : fallback.sid;
            const found = collection && Object.values(collection.parts).some((part) => part.variants.some((variant) => variant.items.some((item) => item.key === key)));
            if (!found) add(`Fallback ${name} references an unknown item.`, { path: result.path, field: `fallbacks.${name}` });
          }
        }
        for (const [name, resource] of Object.entries(result.configuration.resources || {})) {
          try { safeMediaPath(resource); } catch (error) { add(error.message, { path: result.path, field: `resources.${name}` }); continue; }
          if (!media.fileIndex?.has(resource) || !book.manifest.files?.some((item) => (typeof item === 'string' ? item : item.path) === resource)) add(`Undeclared experience resource ${resource}.`, { path: result.path, field: `resources.${name}` });
        }
      } catch (error) { add(error.message, { code: error.code, path: error.path || book.manifestPath, book_id: book.id, experience_id: entry.experience_id }); }
    }
  }
  for (const row of products) {
    for (const language of [row.source_language, row.default_content_language, ...String(row.content_languages || '').split(',')].filter(Boolean)) if (languages.size && !languages.has(language)) add(`Unknown language ${language}.`, { path: config.products?.path, row: row.product_id, field: 'content_languages' });

  }
  for (const [group, contract, keys, source] of [
    ['product_names', 'platform-product-names', ['product_id'], products], ['book_names', 'platform-book-names', ['book_id'], links], ['experience_names', 'platform-experience-names', ['book_id', 'experience_id'], experiences]
  ]) {
    for (const [language, reference] of Object.entries(config[group] || {})) {
      if (languages.size && !languages.has(language)) add(`Unknown language ${language}.`, { path: reference?.path });
      await read(reference, contract);
    }
  }
  return { blocking: Object.freeze(blocking), warnings: Object.freeze(warnings) };
}

function looseRows(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  const headers = (lines.shift() || '').split('#');
  return lines.map((line) => Object.fromEntries(line.split('#').map((value, index) => [headers[index], decode(value)])));
}

function productExperience(product, experienceId) {
  const path = `data/experiences/${experienceId}/experience.json`;
  const text = product.productText?.[path];
  if (!text) throw kitError(`Product ${product.id} does not provide ${path}.`, { path });
  try { return JSON.parse(text); } catch (error) { throw kitError(`${path} is not valid JSON: ${error.message}`, { path }); }
}

async function buildConfiguredExperiences(workspace, media) {
  const products = listProducts(workspace); const rawProducts = new Map(workspace.products.map((product) => [product.id, product])); const collectionCache = new Map(); const result = [];
  const bookCollections = async (bookId) => { if (!collectionCache.has(bookId)) collectionCache.set(bookId, await collections(media, bookId)); return collectionCache.get(bookId); };
  for (const product of products) {
    const raw = rawProducts.get(product.id);
    for (const summary of product.experiences) {
      const config = productExperience(raw, summary.id); const bindings = {}; const rows = [];
      const bookIds = Array.isArray(config.verseCollections) && config.verseCollections.length ? config.verseCollections : (Array.isArray(summary.bookIds) && summary.bookIds.length ? summary.bookIds : [summary.bookId || config.verseCollection].filter(Boolean));
      for (const [bindingSlotId, input] of Object.entries(config.bindings || {})) {
        const slot = Object.freeze({ binding_slot_id: bindingSlotId, content_type: input.contentType, part: input.part, follows_profile_language: input.followsProfileLanguage === true, variantPreferences: Object.freeze(input.variantPreferences || {}), renditionPreferences: Object.freeze(input.renditionPreferences || {}), collections: Object.freeze([...(input.collections || [])]) });
        if (!slot.content_type || !slot.part) throw kitError(`${product.id}/${summary.id}/${bindingSlotId} requires contentType and part.`);
        bindings[bindingSlotId] = slot;
        for (const bookId of bookIds) {
          const resource = config.collectionResources?.[bookId]?.[input.resource] || config.resources?.[input.resource];
          if (input.collection) {
            const collectionId = input.collection === '$book' ? bookId : input.collection;
            const collection = (await bookCollections(bookId)).find((entry) => entry.content_type === slot.content_type && entry.collection_id === collectionId);
            if (!collection) throw kitError(`${product.id}/${summary.id}/${bindingSlotId} references unknown collection ${collectionId}.`);
            let keys = collection.parts[slot.part]?.expected_keys || [];
            if (resource) keys = looseRows(await media.readText(resource)).map((row) => row.sid).filter(Boolean);
            for (const [index, key] of keys.entries()) rows.push(Object.freeze({ owner_key: key, order: String(index + 1), binding_slot_id: bindingSlotId, book_id: bookId, content_type: slot.content_type, collection_id: collectionId, item_key: key }));
            continue;
          }
          if (!resource || !input.collectionField || !input.orderField) throw kitError(`${product.id}/${summary.id}/${bindingSlotId} requires a resource and collection/order fields.`);
          for (const row of looseRows(await media.readText(resource))) {
            const collectionId = row[input.collectionField]; const itemOrder = row[input.orderField];
            if (!collectionId && !itemOrder) continue;
            if (!collectionId || !itemOrder) throw kitError(`${resource} has an incomplete ${bindingSlotId} reference at ${row.sid || row.owner_key}.`, { path: resource });
            rows.push(Object.freeze({ owner_key: row.sid || row.owner_key, order: row.order || '1', binding_slot_id: bindingSlotId, book_id: bookId, content_type: slot.content_type, collection_id: collectionId, item_key: encodeItemKey(row.sid || row.owner_key, itemOrder) }));
          }
        }
      }
      result.push(Object.freeze({ product_id: product.id, experience_id: summary.id, book_ids: Object.freeze(bookIds), bindings: Object.freeze(bindings), rows: Object.freeze(rows) }));
    }
  }
  return Object.freeze(result);
}

export async function configuredExperiences(workspace, media) {
  let byWorkspace = experienceCaches.get(media);
  if (!byWorkspace) { byWorkspace = new WeakMap(); experienceCaches.set(media, byWorkspace); }
  if (!byWorkspace.has(workspace)) byWorkspace.set(workspace, buildConfiguredExperiences(workspace, media));
  return byWorkspace.get(workspace);
}

export async function usage(workspace, media, target, { resolveVariant = null, experiences = null } = {}) {
  const matches = []; const collectionCache = new Map();
  for (const experience of experiences || await configuredExperiences(workspace, media)) for (const row of experience.rows) {
    if (target.book_id && row.book_id !== target.book_id) continue;
    if (target.content_type && row.content_type !== target.content_type) continue;
    if (row.collection_id !== target.collection_id) continue;
    const slot = experience.bindings[row.binding_slot_id];
    if (target.variant_id) {
      if (typeof resolveVariant !== 'function') throw kitError('Variant-specific usage requires the shared resolveVariant function.');
      if (!collectionCache.has(row.book_id)) collectionCache.set(row.book_id, await collections(media, row.book_id));
      const collection = collectionCache.get(row.book_id).find((entry) => entry.content_type === row.content_type && entry.collection_id === row.collection_id);
      const resolved = resolveVariant(collection, { part: slot.part, key: row.item_key, preferences: slot.variantPreferences, renditionPreferences: slot.renditionPreferences });
      if (resolved.variant?.variant_id !== target.variant_id) continue;
    }
    const key = `${experience.product_id}:${experience.experience_id}:${row.binding_slot_id}:${row.book_id}:${row.collection_id}`;
    if (!matches.some((entry) => entry.key === key)) matches.push(Object.freeze({ key, product_id: experience.product_id, experience_id: experience.experience_id, binding_slot_id: row.binding_slot_id, book_id: row.book_id, content_type: row.content_type, collection_id: row.collection_id, variant_id: target.variant_id || null }));
  }
  return Object.freeze(matches);
}
export async function openMedia(readText) {
  if (typeof readText !== 'function') throw kitError('openMedia requires a readText(logicalPath) function.');
  let catalog; try { catalog = normalizeMediaCatalog(JSON.parse(await readText('catalog.json'))); } catch (error) { throw kitError(error.message, { path: 'catalog.json', code: error.code, minimumKitVersion: error.minimumKitVersion }); }
  const minimumKitVersion = catalog.minimum_kit_version || catalog.content_kit_version;
  if (compareKitVersions(minimumKitVersion, KIT_VERSION) > 0) throw kitError(`Media requires Content-Kit ${minimumKitVersion}; this app has ${KIT_VERSION}.`, { path: 'catalog.json', code: 'KIT_UPDATE_REQUIRED' });
  const fileIndex = new Map(); const inventoryParts = [];
  for (const mount of catalog.mounts) for (const part of mount.inventories) {
    if (!part.id || !part.path || !/^[a-f0-9]{64}$/.test(part.hash)) throw kitError(`Mount ${mount.mount_id} has an invalid inventory declaration.`, { path: 'catalog.json' });
    let inventory; try {
      const text = await readText(part.path);
      if (await stageAHash(text) !== part.hash) throw kitError(`Inventory hash mismatch for ${part.path}.`, { code: 'hash_mismatch', path: part.path });
      inventory = JSON.parse(text);
    } catch (error) { throw kitError(error.message, { path: part.path, code: error.code }); }
    if (String(inventory.content_kit_version || '').split('.')[0] !== String(KIT_API)) throw kitError(`${part.path} requires an unsupported Content-Kit version.`, { path: part.path });
    for (const entry of inventory.files || []) {
      const path = safeMediaPath(entry.path);
      if (fileIndex.has(path)) throw kitError(`Logical path ${path} appears in more than one mount inventory.`, { path });
      if (!CONTRACTS[entry.contract]) throw kitError(`${path} declares unknown contract ${entry.contract || '(empty)'}.`, { path });
      const productConfigVersion = catalog.product_config?.schema_version;
      const localizedProductFile = ['platform-product-names', 'platform-book-names', 'platform-experience-names'].includes(entry.contract);
      fileIndex.set(path, Object.freeze({ ...entry, path, mountId: mount.mount_id, inventory: part.path, ...(localizedProductFile && productConfigVersion === 2 ? { _productConfigVersion: 2 } : {}) }));
    }
    inventoryParts.push(Object.freeze({ ...part, mountId: mount.mount_id, value: inventory }));
  }
  const globalRegistries = {};
  for (const [name, path] of Object.entries(catalog.registries || {})) {
    const file = fileIndex.get(path);
    if (!file) throw kitError(`Global registry ${name} is not inventoried: ${path}.`, { path });
    const contract = contractFor(file);
    globalRegistries[name] = Object.freeze({ path, file, rows: Object.freeze(parseCollectionTable(await readText(path), expectedHeaders(contract), path).rows.map(Object.freeze)) });
  }
  const problems = contributorPortraitProblems(globalRegistries.contributors, fileIndex);
  const books = await Promise.all(catalog.books.map(async (entry) => { try { const text = await readText(entry.manifest); if (await stageAHash(text) !== entry.manifest_hash || fileIndex.get(entry.manifest)?.hash !== entry.manifest_hash) throw kitError(`Book manifest hash mismatch for ${entry.manifest}.`, { code: 'hash_mismatch', path: entry.manifest }); const manifest = validateBookManifest(JSON.parse(text), entry.book_id); return Object.freeze({ id: entry.book_id, manifestPath: entry.manifest, manifest, name: manifest.name || {}, languages: Object.freeze(Object.keys(manifest.runtime_view?.verses?.masters || {})), problems: Object.freeze([]) }); } catch (error) { return Object.freeze({ id: entry.book_id, manifestPath: entry.manifest, manifest: null, name: {}, languages: Object.freeze([]), problems: Object.freeze([{ path: entry.manifest, message: error.message }]) }); } }));
  return Object.freeze({ catalog, catalogFile: Object.freeze({ path: 'catalog.json', contract: 'media-catalog', language: null, role: 'media-catalog' }), books: Object.freeze(books), fileIndex, inventoryParts: Object.freeze(inventoryParts), registries: Object.freeze(globalRegistries), problems: Object.freeze(problems), readText });
}
export function openMediaSnapshot(snapshot) {
  const values = snapshot?.texts instanceof Map ? snapshot.texts : new Map(Object.entries(snapshot?.texts || {}));
  if (snapshot?.catalogText != null) values.set('catalog.json', String(snapshot.catalogText));
  return openMedia(async (path) => { if (!values.has(path)) throw kitError(`Snapshot does not contain ${path}.`, { path }); return values.get(path); });
}

export function validationRegistries(media) {
  const ids = (name, field) => Object.freeze((media?.registries?.[name]?.rows || []).map((row) => row[field]).filter(Boolean));
  return Object.freeze({
    languages: ids('languages', 'language_id'),
    contributors: ids('contributors', 'contributor_id'),
    cuePurposes: ids('cue_purposes', 'cue_id')
  });
}

function contributorRoles(value) {
  return String(value || '').split(',').map((role) => role.trim()).filter(Boolean);
}

function portraitPathProblem(row, registryPath) {
  const portraitUrl = String(row?.portrait_url || '').trim();
  if (!portraitUrl) return null;
  if (!contributorRoles(row.roles).includes('acharya')) return fieldProblem(registryPath, row.contributor_id, 'portrait_url', 'Only an Acharya contributor may set portrait_url.');
  try { safeMediaPath(portraitUrl); } catch (error) { return fieldProblem(registryPath, row.contributor_id, 'portrait_url', error.message); }
  const prefix = `image/profile/acharya/${row.contributor_id}-`;
  if (!portraitUrl.startsWith(prefix) || !/\.(?:webp|png)$/i.test(portraitUrl)) return fieldProblem(registryPath, row.contributor_id, 'portrait_url', 'portrait_url must be image/profile/acharya/<contributor_id>-<n>.webp or .png.');
  return null;
}

export function contributorPortraitProblems(registry, fileIndex = new Map()) {
  const rows = registry?.rows || [];
  const registryPath = registry?.path || 'registry/contributors.csv';
  const problems = [];
  for (const row of rows) {
    const structural = portraitPathProblem(row, registryPath);
    if (structural) { problems.push(Object.freeze(structural)); continue; }
    const portraitUrl = String(row?.portrait_url || '').trim();
    if (!portraitUrl) continue;
    const file = fileIndex.get(portraitUrl);
    if (!file) { problems.push(Object.freeze(fieldProblem(registryPath, row.contributor_id, 'portrait_url', `portrait_url is not inventoried: ${portraitUrl}.`))); continue; }
    const mimeType = String(file.mime_type || '').split(';')[0].toLowerCase();
    if (!['image/webp', 'image/png'].includes(mimeType)) problems.push(Object.freeze(fieldProblem(registryPath, row.contributor_id, 'portrait_url', `portrait_url must reference an inventoried WebP or PNG image: ${portraitUrl}.`)));
  }
  return Object.freeze(problems);
}

export function validateContributorPortraits(registry, fileIndex = new Map()) {
  const problems = contributorPortraitProblems(registry, fileIndex);
  if (problems.length) throw kitError(problems[0].message, problems[0]);
  const rows = registry?.rows || [];
  return Object.freeze(rows);
}

export function resolveContributorPortrait(media, contributorId) {
  const registry = media?.registries?.contributors;
  const contributor = registry?.rows?.find((row) => row.contributor_id === contributorId);
  if (!contributor) throw kitError(`Unknown contributor: ${contributorId}.`, { path: registry?.path || 'registry/contributors.csv', key: contributorId });
  validateContributorPortraits({ ...registry, rows: [contributor] }, media?.fileIndex);
  const portraitUrl = String(contributor.portrait_url || '').trim();
  if (!portraitUrl) return null;
  const file = media.fileIndex.get(portraitUrl);
  return Object.freeze({ contributor_id: contributor.contributor_id, name: contributor.name, roles: Object.freeze(contributorRoles(contributor.roles)), portrait_url: portraitUrl, file: Object.freeze({ path: file.path, hash: file.hash, mime_type: file.mime_type, mount_id: file.mountId }) });
}

export function encodeItemKey(...components) {
  const values = components.flat().map((value) => String(value ?? ''));
  if (!values.length || values.some((value) => !value || value.includes(':'))) throw kitError('Item-key components must be non-empty and cannot contain a colon.');
  return values.join(':');
}

function parsedAttribute(name, value) {
  if (name === 'languages' || name === 'subtitles' || name === 'voice') return ['none', 'any'].includes(value) ? value : String(value).split(',').map((item) => item.trim()).filter(Boolean);
  return value;
}

function collectionFile(media, path, language = null) {
  const entry = media.fileIndex.get(path);
  if (!entry) throw kitError(`Mount inventories do not declare ${path}.`, { path });
  const contract = contractFor(entry);
  return Object.freeze({ path, contract: entry.contract, language, role: contract.role, editable: contract.editable && !path.includes('/runtime/'), generated: contract.generated || path.includes('/runtime/'), hash: entry.hash, size: entry.size, mimeType: entry.mime_type, mountId: entry.mountId });
}

function renditionFor(media, values, order = 1) {
  const asset = Object.entries(values).find(([field, value]) => field.endsWith('_url') && isLogicalMediaPath(value))?.[1];
  if (!asset) return [];
  const file = media.fileIndex.get(asset);
  if (!file) return [];
  const mime = String(file.mime_type || '').split(';')[0].toLowerCase();
  const format = Object.freeze({
    'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/opus': 'opus',
    'image/svg+xml': 'svg', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
    'video/mp4': 'mp4', 'video/webm': 'webm', 'application/json': 'json'
  })[mime] || mime.split('/')[1] || 'asset';
  return [Object.freeze({ rendition_id: `rendition-${order}`, order, format, mime_type: file.mime_type, asset, hash: file.hash })];
}

async function buildCollections(media, bookId) {
  const book = media?.books?.find((entry) => entry.id === bookId);
  if (!book?.manifest) throw kitError(book?.problems?.[0]?.message || `Unknown book ${bookId}.`, { path: book?.manifestPath });
  const result = [];
  const contributorIds = new Set((media.registries.contributors?.rows || []).map((row) => row.contributor_id));
  for (const declaration of book.manifest.collections || []) {
    const registryFile = collectionFile(media, declaration.registry);
    const defaultsFile = collectionFile(media, declaration.defaults);
    const registry = parseCollectionTable(await media.readText(declaration.registry), expectedHeaders(contractFor(registryFile)), declaration.registry);
    const defaults = parseCollectionTable(await media.readText(declaration.defaults), expectedHeaders(contractFor(defaultsFile)), declaration.defaults);
    const partTables = new Map();
    for (const [partId, partDeclaration] of Object.entries(declaration.parts || {})) {
      const file = collectionFile(media, partDeclaration.variants);
      partTables.set(partId, { file, table: parseCollectionTable(await media.readText(partDeclaration.variants), expectedHeaders(contractFor(file)), partDeclaration.variants) });
    }
    for (const row of registry.rows) {
      const problems = []; const parts = {}; const registryFiles = { collection: registryFile, defaults: defaultsFile, variants: {} };
      const contributors = String(row.contributors || '').split(',').map((value) => value.trim()).filter(Boolean);
      for (const contributor of contributors) if (!contributorIds.has(contributor)) problems.push(Object.freeze({ field: 'contributors', message: `Unknown contributor ${contributor}.` }));
      for (const [partId, value] of partTables) {
        registryFiles.variants[partId] = value.file;
        const variants = [];
        for (const variantRow of value.table.rows.filter((candidate) => candidate.collection_id === row.collection_id)) {
          try {
            const contentFile = collectionFile(media, variantRow.content_url, Array.isArray(parsedAttribute('languages', variantRow.languages)) && parsedAttribute('languages', variantRow.languages).length === 1 ? parsedAttribute('languages', variantRow.languages)[0] : null);
            const parsed = readItems(contentFile, await media.readText(contentFile.path));
            const attributes = Object.fromEntries(Object.entries(variantRow).filter(([name]) => !['collection_id', 'variant_id', 'content_url'].includes(name)).map(([name, item]) => [name, parsedAttribute(name, item)]));
            for (const contributor of Array.isArray(attributes.voice) ? attributes.voice : []) if (!contributorIds.has(contributor)) problems.push(Object.freeze({ part: partId, variant_id: variantRow.variant_id, field: 'voice', message: `Unknown contributor ${contributor}.` }));
            const items = parsed.items.map((item, index) => Object.freeze({ key: item.key, values: Object.freeze({ ...item.values }), renditions: Object.freeze(renditionFor(media, item.values, index + 1)) }));
            variants.push(Object.freeze({ collection_id: row.collection_id, variant_id: variantRow.variant_id, attributes: Object.freeze(attributes), content_url: variantRow.content_url, file: contentFile, content_fields: contractFor(contentFile).contentFields || null, items: Object.freeze(items) }));
          } catch (error) { problems.push(Object.freeze({ part: partId, variant_id: variantRow.variant_id, message: error.message })); }
        }
        const defaultVariantId = defaults.rows.find((item) => item.collection_id === row.collection_id && item.part === partId)?.default_variant_id || '';
        const baseline = variants.find((variant) => variant.variant_id === defaultVariantId) || variants[0];
        parts[partId] = Object.freeze({ default_variant_id: defaultVariantId, expected_keys: Object.freeze((baseline?.items || []).map((item) => item.key)), variants: Object.freeze(variants) });
      }
      const itemIndex = declaration.indexes?.[row.collection_id] ? collectionFile(media, declaration.indexes[row.collection_id]) : null;
      result.push(Object.freeze({ book_id: bookId, content_type: declaration.content_type, collection_id: row.collection_id, contributors: Object.freeze(contributors), license: row.license || '', source: row.source || '', parts: Object.freeze(parts), item_index: itemIndex, registry_files: Object.freeze({ ...registryFiles, variants: Object.freeze(registryFiles.variants) }), problems: Object.freeze(problems) }));
    }
  }
  return Object.freeze(result);
}

export async function collections(media, bookId) {
  let byBook = collectionCaches.get(media);
  if (!byBook) { byBook = new Map(); collectionCaches.set(media, byBook); }
  if (!byBook.has(bookId)) byBook.set(bookId, buildCollections(media, bookId));
  return byBook.get(bookId);
}
export async function contentTree(media, bookId) {
  const book = media?.books?.find((entry) => entry.id === bookId); if (!book?.manifest) throw kitError(book?.problems?.[0]?.message || `Unknown book ${bookId}.`, { path: book?.manifestPath });
  const listed = new Set([book.manifestPath, ...manifestPaths(book.manifest)]); const claimed = new Map(); const nodes = [];
  const languageByPath = new Map([
    ...Object.entries(book.manifest.runtime_view?.verses?.masters || {}).map(([language, path]) => [path, language]),
    ...Object.entries(book.manifest.runtime_view?.registries?.verses?.localized || {}).map(([language, path]) => [path, language]),
    ...Object.entries(book.manifest.chapters?.localized || {}).map(([language, path]) => [path, language])
  ]);
  const descriptor = (path) => { const entry = media.fileIndex.get(path); if (!entry) throw kitError(`Mount inventories do not declare ${path}.`, { path }); const contract = CONTRACTS[entry.contract]; const generated = contract.generated || path.includes('/runtime/'); const views = book.manifest.chapters && ['source-master', 'localized-master'].includes(entry.contract) ? Object.freeze([]) : contract.views; return Object.freeze({ path, contract: entry.contract, language: languageByPath.get(path) || null, role: contract.role, editable: contract.editable && !generated, generated, views, mountId: entry.mountId, hash: entry.hash, size: entry.size, mimeType: entry.mime_type }); };
  const claim = (path, owner) => { if (!listed.has(path)) return null; const previous = claimed.get(path); if (previous) return { used: true, owner: previous, file: descriptor(path) }; claimed.set(path, owner); return { used: false, owner, file: descriptor(path) }; };
  const addNode = (kind, id, title, paths, { registry = null, uses = [] } = {}) => { const owned = []; const referenced = [...uses]; for (const path of [...new Set(paths.filter(Boolean))]) { const result = claim(path, `${kind}:${id}`); if (!result) continue; if (result.used) referenced.push(path); else owned.push(result.file); } nodes.push(Object.freeze({ kind, id, collectionId: id, title: String(title || id), editable: owned.some((file) => file.editable) ? 'text' : 'none', files: Object.freeze(owned), uses: Object.freeze([...new Set(referenced)]), registry: registry ? Object.freeze(registry) : undefined })); };
  if (book.manifest.chapters) addNode('chapters', bookId, 'Chapters', [book.manifest.chapters.structural, ...Object.values(book.manifest.chapters.localized || {})]);
  for (const collection of await collections(media, bookId)) {
    const paths = [collection.registry_files.collection.path, collection.registry_files.defaults.path, collection.item_index?.path, ...Object.values(collection.registry_files.variants).map((file) => file.path)];
    for (const part of Object.values(collection.parts)) for (const variant of part.variants) {
      paths.push(variant.content_url);
      if (Array.isArray(variant.attributes.languages) && variant.attributes.languages.length === 1) languageByPath.set(variant.content_url, variant.attributes.languages[0]);
      for (const item of variant.items) for (const rendition of item.renditions || []) paths.push(rendition.asset);
    }
    const metadata = collection.parts['collection-metadata']?.variants.flatMap((variant) => variant.items).find((item) => item.values.title)?.values;
    addNode('collection', `${collection.content_type}:${collection.collection_id}`, metadata?.title || collection.collection_id, paths, { registry: { path: collection.registry_files.collection.path, key: collection.collection_id } });
  }
  const runtimePaths = [
    book.manifest.runtime_view?.verses?.catalog,
    ...Object.values(book.manifest.runtime_view?.verses?.masters || {}),
    book.manifest.runtime_view?.registries?.verses?.structural,
    ...Object.values(book.manifest.runtime_view?.registries?.verses?.localized || {}),
    ...['audio', 'images', 'deck', 'text'].map((name) => book.manifest.runtime_view?.registries?.[name]).filter(Boolean)
  ];
  addNode('runtime', bookId, 'Generated runtime view', runtimePaths);
  for (const experience of book.manifest.experiences || []) {
    const navigation = experience.navigation || {};
    for (const [language, path] of Object.entries(navigation.view_names || {})) languageByPath.set(path, language);
    for (const [language, path] of Object.entries(navigation.group_names || {})) languageByPath.set(path, language);
    const navigationPaths = [navigation.views, navigation.groups, ...Object.values(navigation.view_names || {}), ...Object.values(navigation.group_names || {})];
    if (navigation.views && media.fileIndex.has(navigation.views)) {
      try { for (const item of readItems(media.fileIndex.get(navigation.views), await media.readText(navigation.views)).items) navigationPaths.push(item.values.sequence); } catch { /* An invalid view remains available to inspect and repair. */ }
    }
    addNode('experience', experience.id, experience.id, [...(experience.files || []), ...navigationPaths]);
  }
  addNode('manifest', 'manifest', 'manifest', [book.manifestPath]);
  const remaining = [...listed].filter((path) => !claimed.has(path)); if (remaining.length) addNode('other', 'other', 'other', remaining);
  const resources = [...listed].filter((path) => media.fileIndex.has(path)).map(descriptor);
  nodes.push(Object.freeze({ kind: 'resources', id: bookId, collectionId: bookId, title: 'resources', editable: 'none', files: Object.freeze(resources), uses: Object.freeze([]) }));
  return Object.freeze(nodes);
}

function mutationBook(media, bookId) {
  const book = media?.books?.find((entry) => entry.id === bookId);
  if (!book?.manifest) throw kitError(book?.problems?.[0]?.message || `Unknown book ${bookId}.`);
  return book;
}

async function navigationSnapshot(media, bookId, experienceId) {
  const book = mutationBook(media, bookId);
  const experience = (book.manifest.experiences || []).find((entry) => entry?.id === experienceId);
  if (!experience) throw kitError(`Unknown experience ${experienceId}.`);
  if (!experience.navigation) return null;
  const declared = new Set(manifestPaths(book.manifest));
  const readRows = async (path, contract) => {
    path = safeMediaPath(path);
    const file = media.fileIndex.get(path);
    if (!declared.has(path) || !file || file.contract !== contract) throw kitError(`Navigation resource ${path} must be declared and inventoried as ${contract}.`, { path });
    const text = await media.readText(path);
    const problems = checkFile(file, text);
    if (problems.length) throw kitError(problems[0].message, problems[0]);
    return readItems(file, text).items.map((item) => item.values);
  };
  const sourcePath = book.manifest.runtime_view?.verses?.masters?.sa;
  const chapterPath = book.manifest.chapters?.structural;
  if (!sourcePath || !chapterPath) throw kitError('Navigation requires a source master and chapter registry.');
  const canonical = await readRows(sourcePath, 'source-master');
  const chapters = await readRows(chapterPath, 'book-chapters');
  const chapterNames = {};
  for (const [language, path] of Object.entries(book.manifest.chapters.localized || {})) {
    chapterNames[language] = Object.fromEntries((await readRows(path, 'book-chapter-names')).map((row) => [row.cid, row.name]));
  }
  const sequencePaths = (experience.files || []).filter((path) => media.fileIndex.get(path)?.contract === 'sequence');
  if (sequencePaths.length !== 1) throw kitError(`Experience ${experienceId} requires exactly one canonical sequence.`);
  const experienceSids = (await readRows(sequencePaths[0], 'sequence')).map((row) => row.sid);
  return loadNavigationModel({ declaration: experience.navigation, readRows, canonical, experienceSids, chapters, chapterNames });
}

export async function validateNavigationViews(media, bookId, experienceId) {
  const model = await navigationSnapshot(media, bookId, experienceId);
  return model ? validateNavigationModel(model) : { errors: [], warnings: [] };
}

export async function listNavigationViews(media, bookId, experienceId, language = 'en') {
  const model = await navigationSnapshot(media, bookId, experienceId);
  if (!model) return [];
  return [...model.views].sort((a, b) => Number(a.order) - Number(b.order)).map((view) => ({ ...view, name: (model.viewNames[language] || []).find((row) => row.view_id === view.view_id)?.name || (model.viewNames.en || []).find((row) => row.view_id === view.view_id)?.name || view.view_id }));
}

export async function readNavigationView(media, bookId, experienceId, viewId, language = 'en') {
  const model = await navigationSnapshot(media, bookId, experienceId);
  return model ? readNavigationModel(model, viewId, language) : null;
}

export async function navigationCoverage(media, bookId, experienceId, viewId) {
  const model = await navigationSnapshot(media, bookId, experienceId);
  return model ? navigationModelCoverage(model, viewId) : null;
}

function runtimePaths(manifest) {
  const paths = [];
  const visit = (value) => { if (typeof value === 'string' && value.includes('/runtime/')) paths.push(value); else if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value === 'object') Object.values(value).forEach(visit); };
  visit(manifest.runtime_view || {});
  return [...new Set(paths)].sort();
}

function mutationAffected(media, book) {
  return Object.freeze({
    runtime: Object.freeze(runtimePaths(book.manifest)),
    inventories: Object.freeze(media.inventoryParts.map((entry) => entry.path)),
    manifests: Object.freeze([book.manifestPath]),
    catalog: Object.freeze(['catalog.json']),
    activation: Object.freeze(['media.ver'])
  });
}

async function mutationPlan(media, book, operation, specifications, hashText) {
  if (typeof hashText !== 'function') throw kitError('Mutation planning requires hashText(text).');
  const writes = [];
  for (const specification of specifications) {
    const text = String(specification.text); const existing = media.fileIndex.has(specification.path) || specification.path === book.manifestPath;
    let before = '';
    if (existing) before = await media.readText(specification.path);
    const descriptor = { path: specification.path, contract: specification.contract };
    const problems = checkFile(descriptor, text);
    if (problems.length) throw kitError(problems[0].message, problems[0]);
    writes.push(Object.freeze({
      path: specification.path, contract: specification.contract, stage: specification.stage || (specification.path.includes('/registry/') ? 'registry' : 'content'), text,
      precondition: Object.freeze(existing ? { hash: await hashText(before) } : { absent: true }),
      postcondition: Object.freeze({ hash: await hashText(text) })
    }));
  }
  return Object.freeze({ operation, book_id: book.id, writes: Object.freeze(writes), affected: mutationAffected(media, book) });
}

function navigationRowsText(contract, rows) {
  const headers = CONTRACTS[contract].headers;
  return `${headers.join('#')}\n${rows.map((row) => headers.map((name) => encode(row[name] ?? '')).join('#')).join('\n')}${rows.length ? '\n' : ''}`;
}

export async function planNavigationVerseMutation(media, input, { hashText } = {}) {
  const book = mutationBook(media, input.book_id);
  const model = await navigationSnapshot(media, input.book_id, input.experience_id);
  if (!model) throw kitError('Experience has no navigation declaration.');
  const view = model.views.find((entry) => entry.view_id === input.view_id);
  if (!view || view.type !== 'grouped') throw kitError('Verse edits require a grouped navigation view.');
  const rows = model.sequences[view.sequence];
  const index = rows.findIndex((row) => row.sid === input.sid);
  if (input.operation === 'add') {
    if (index >= 0) throw kitError(`SID ${input.sid} is already in this view.`);
    const position = input.position == null ? rows.length + 1 : Number(input.position);
    if (!Number.isInteger(position) || position < 1 || position > rows.length + 1) throw kitError('Invalid verse position.');
    rows.splice(position - 1, 0, { sid: input.sid, group_id: input.group_id || '', role: input.role || '' });
  } else {
    if (index < 0) throw kitError(`SID ${input.sid} is not in this view.`);
    if (input.operation === 'remove') rows.splice(index, 1);
    else if (input.operation === 'change') Object.assign(rows[index], Object.fromEntries(['group_id', 'role'].filter((key) => Object.hasOwn(input, key)).map((key) => [key, input[key]])));
    else if (input.operation === 'move') {
      const position = Number(input.position);
      if (!Number.isInteger(position) || position < 1 || position > rows.length) throw kitError('Invalid verse position.');
      const [row] = rows.splice(index, 1);
      if (Object.hasOwn(input, 'group_id')) row.group_id = input.group_id;
      rows.splice(position - 1, 0, row);
    } else throw kitError(`Unsupported navigation verse mutation ${input.operation}.`);
  }
  rows.forEach((row, index) => { row.position = String(index + 1); });
  const plan = await mutationPlan(media, book, `navigation-verse:${input.operation}`, [{ path: view.sequence, contract: 'navigation-sequence', text: navigationRowsText('navigation-sequence', rows) }], hashText);
  return Object.freeze({ ...plan, validation: validateNavigationModel(model), impact: navigationModelCoverage(model, view.view_id) });
}

export async function planNavigationGroupMutation(media, input, { hashText } = {}) {
  const book = mutationBook(media, input.book_id);
  const experience = book.manifest.experiences.find((entry) => entry.id === input.experience_id);
  const model = await navigationSnapshot(media, input.book_id, input.experience_id);
  const view = model?.views.find((entry) => entry.view_id === input.view_id);
  if (!view || view.type !== 'grouped') throw kitError('Group edits require a grouped navigation view.');
  const groups = model.groups;
  const group = groups.find((entry) => entry.view_id === input.view_id && entry.group_id === input.group_id);
  const rows = model.sequences[view.sequence];
  let groupChanged = false, sequenceChanged = false;
  if (input.operation === 'add') {
    if (group || !input.group_id) throw kitError('Group ID is missing or already exists.');
    groups.push({ view_id: input.view_id, group_id: input.group_id, parent_id: input.parent_id || '', chapter: input.chapter || '' });
    groupChanged = true;
  } else if (!group) throw kitError(`Unknown group ${input.group_id}.`);
  else if (input.operation === 'remove') {
    if (groups.some((entry) => entry.view_id === input.view_id && entry.parent_id === group.group_id) || rows.some((entry) => entry.group_id === group.group_id)) throw kitError('The group is not empty.');
    groups.splice(groups.indexOf(group), 1); groupChanged = true;
    for (const names of Object.values(model.groupNames)) { const index = names.findIndex((entry) => entry.view_id === input.view_id && entry.group_id === input.group_id); if (index >= 0) names.splice(index, 1); }
  } else if (input.operation === 'change' || input.operation === 'move') {
    if (Object.hasOwn(input, 'parent_id')) { group.parent_id = input.parent_id; groupChanged = true; }
    if (Object.hasOwn(input, 'chapter')) { group.chapter = input.chapter; groupChanged = true; }
    if (input.operation === 'move') {
      const own = groups.filter((entry) => entry.view_id === input.view_id);
      const descendants = new Set([group.group_id]);
      let size;
      do { size = descendants.size; for (const entry of own) if (descendants.has(entry.parent_id)) descendants.add(entry.group_id); } while (size !== descendants.size);
      if (descendants.has(group.parent_id) || (input.before_group_id && descendants.has(input.before_group_id))) throw kitError('A group cannot move into its own subtree.');
      const target = input.before_group_id && own.find((entry) => entry.group_id === input.before_group_id);
      if (input.before_group_id && (!target || target.parent_id !== group.parent_id)) throw kitError('The target must be a sibling group.');
      const targetIds = new Set(target ? [target.group_id] : []);
      do { size = targetIds.size; for (const entry of own) if (targetIds.has(entry.parent_id)) targetIds.add(entry.group_id); } while (size !== targetIds.size);
      const moving = rows.filter((row) => descendants.has(row.group_id));
      const remaining = rows.filter((row) => !descendants.has(row.group_id));
      let position = target ? remaining.findIndex((row) => targetIds.has(row.group_id)) : remaining.length;
      if (!target && group.parent_id) {
        const siblings = new Set([group.parent_id]);
        do { size = siblings.size; for (const entry of own) if (siblings.has(entry.parent_id) && !descendants.has(entry.group_id)) siblings.add(entry.group_id); } while (size !== siblings.size);
        const last = remaining.reduce((found, row, index) => siblings.has(row.group_id) ? index : found, -1);
        if (last >= 0) position = last + 1;
      }
      if (target && position < 0) throw kitError('The target group has no verses.');
      remaining.splice(position, 0, ...moving); rows.splice(0, rows.length, ...remaining);
      rows.forEach((row, index) => { row.position = String(index + 1); }); sequenceChanged = true;
    }
  } else throw kitError(`Unsupported navigation group mutation ${input.operation}.`);
  for (const [language, name] of Object.entries(input.names || {})) {
    if (!model.groupNames[language]) throw kitError(`No group names file is declared for ${language}.`);
    const names = model.groupNames[language]; const existing = names.find((entry) => entry.view_id === input.view_id && entry.group_id === input.group_id);
    if (existing) existing.name = name; else names.push({ view_id: input.view_id, group_id: input.group_id, name });
  }
  const specs = [];
  if (groupChanged) specs.push({ path: experience.navigation.groups, contract: 'navigation-groups', text: navigationRowsText('navigation-groups', groups) });
  if (sequenceChanged) specs.push({ path: view.sequence, contract: 'navigation-sequence', text: navigationRowsText('navigation-sequence', rows) });
  for (const [language, names] of Object.entries(model.groupNames)) if (input.operation === 'remove' || Object.hasOwn(input.names || {}, language)) specs.push({ path: experience.navigation.group_names[language], contract: 'navigation-group-names', text: navigationRowsText('navigation-group-names', names) });
  const plan = await mutationPlan(media, book, `navigation-group:${input.operation}`, specs, hashText);
  return Object.freeze({ ...plan, validation: validateNavigationModel(model), impact: navigationModelCoverage(model, view.view_id) });
}

export async function planNavigationViewMutation(media, input, { hashText } = {}) {
  const book = mutationBook(media, input.book_id);
  const experience = book.manifest.experiences.find((entry) => entry.id === input.experience_id);
  const model = await navigationSnapshot(media, input.book_id, input.experience_id);
  if (!model) throw kitError('Experience has no navigation declaration.');
  const view = model.views.find((entry) => entry.view_id === input.view_id);
  const specs = [];
  if (input.operation === 'add') {
    if (view || !input.view_id) throw kitError('View ID is missing or already exists.');
    const values = { order: String(Math.max(0, ...model.views.map((entry) => Number(entry.order) || 0)) + 1), enabled: 'false', type: 'grouped', ...input.values, view_id: input.view_id };
    if (values.type !== 'grouped' || media.fileIndex.has(values.sequence)) throw kitError('A new grouped view requires a new sequence path.');
    safeMediaPath(values.sequence);
    const rows = (input.rows || []).map((row, index) => ({ ...row, position: String(index + 1) }));
    model.views.push(values); model.sequences[values.sequence] = rows;
    const text = navigationRowsText('navigation-sequence', rows);
    specs.push({ path: values.sequence, contract: 'navigation-sequence', text });
    if (typeof hashText !== 'function') throw kitError('Mutation planning requires hashText(text).');
    const manifest = structuredClone(book.manifest);
    manifest.files.push({ path: values.sequence, hash: await hashText(text) });
    specs.push({ path: book.manifestPath, contract: 'manifest', text: `${JSON.stringify(manifest, null, 2)}\n`, stage: 'manifest' });
  } else if (!view) throw kitError(`Unknown view ${input.view_id}.`);
  else if (input.operation === 'change') {
    if (input.values?.sequence && input.values.sequence !== view.sequence) throw kitError('A view sequence cannot be replaced by a change operation.');
    if (input.values?.type && input.values.type !== view.type) throw kitError('A view type cannot be changed.');
    Object.assign(view, Object.fromEntries(['order', 'enabled'].filter((key) => Object.hasOwn(input.values || {}, key)).map((key) => [key, String(input.values[key])])));
  } else if (input.operation === 'move') {
    const position = Number(input.position);
    if (!Number.isInteger(position) || position < 1 || position > model.views.length) throw kitError('Invalid view position.');
    model.views.sort((a, b) => Number(a.order) - Number(b.order));
    model.views.splice(model.views.indexOf(view), 1);
    model.views.splice(position - 1, 0, view);
    model.views.forEach((entry, index) => { entry.order = String(index + 1); });
  } else if (input.operation === 'remove') {
    if (model.groups.some((group) => group.view_id === input.view_id)) throw kitError('Remove the view groups before removing the view.');
    model.views.splice(model.views.indexOf(view), 1);
    for (const names of Object.values(model.viewNames)) { const index = names.findIndex((entry) => entry.view_id === input.view_id); if (index >= 0) names.splice(index, 1); }
  } else throw kitError(`Unsupported navigation view mutation ${input.operation}.`);
  if (!model.views.some((entry) => String(entry.enabled) === 'true')) throw kitError('Cannot disable or remove the last enabled view.');
  for (const [language, name] of Object.entries(input.names || {})) {
    if (!model.viewNames[language]) throw kitError(`No view names file is declared for ${language}.`);
    const names = model.viewNames[language]; const existing = names.find((entry) => entry.view_id === input.view_id);
    if (existing) existing.name = name; else names.push({ view_id: input.view_id, name });
  }
  specs.push({ path: experience.navigation.views, contract: 'navigation-views', text: navigationRowsText('navigation-views', model.views) });
  for (const [language, names] of Object.entries(model.viewNames)) if (input.operation === 'remove' || Object.hasOwn(input.names || {}, language)) specs.push({ path: experience.navigation.view_names[language], contract: 'navigation-view-names', text: navigationRowsText('navigation-view-names', names) });
  const plan = await mutationPlan(media, book, `navigation-view:${input.operation}`, specs, hashText);
  return Object.freeze({ ...plan, validation: validateNavigationModel(model), impact: { views: model.views.length } });
}

function mutationCollection(models, contentType, collectionId) {
  const collection = models.find((entry) => entry.content_type === contentType && entry.collection_id === collectionId);
  if (!collection) throw kitError(`Unknown ${contentType} collection ${collectionId}.`);
  return collection;
}

function variantValues(input) {
  return Object.fromEntries(Object.entries(input.attributes || {}).map(([name, value]) => [name, Array.isArray(value) ? value.join(',') : value]).concat([['content_url', input.content_url]]));
}

export async function planItemMutation(media, input, { hashText } = {}) {
  const book = mutationBook(media, input.book_id); const collection = mutationCollection(await collections(media, input.book_id), input.content_type, input.collection_id);
  const variant = collection.parts[input.part]?.variants.find((entry) => entry.variant_id === input.variant_id);
  if (!variant) throw kitError(`${input.collection_id}/${input.part} has no variant ${input.variant_id}.`);
  const original = await media.readText(variant.file.path); let text;
  if (input.operation === 'add') text = insertItem(variant.file, original, input.values, { after: input.after || '' });
  else if (input.operation === 'change') text = updateItem(variant.file, original, input.key, input.values);
  else if (input.operation === 'remove') text = removeItem(variant.file, original, input.key);
  else throw kitError(`Unsupported item mutation ${input.operation}.`);
  return mutationPlan(media, book, `item:${input.operation}`, [{ path: variant.file.path, contract: variant.file.contract, text }], hashText);
}

export async function planVariantMutation(media, input, { hashText } = {}) {
  const book = mutationBook(media, input.book_id); const collection = mutationCollection(await collections(media, input.book_id), input.content_type, input.collection_id);
  const registry = collection.registry_files.variants[input.part];
  if (!registry) throw kitError(`${input.collection_id} has no ${input.part} part.`);
  const original = await media.readText(registry.path); const values = { collection_id: input.collection_id, variant_id: input.variant_id, ...variantValues(input) }; const specifications = [];
  let text;
  if (input.operation === 'add') {
    text = insertItem(registry, original, values);
    const contentText = input.content_text ?? newFile(input.contract, input.content_url);
    specifications.push({ path: input.content_url, contract: input.contract, text: contentText, stage: 'content' });
  } else if (input.operation === 'change') {
    const existing = collection.parts[input.part].variants.find((entry) => entry.variant_id === input.variant_id);
    if (!existing) throw kitError(`${input.collection_id}/${input.part} has no variant ${input.variant_id}.`);
    const changes = { ...variantValues({ attributes: input.attributes || existing.attributes, content_url: input.content_url || existing.content_url }) };
    text = updateItem(registry, original, encodeItemKey(input.collection_id, input.variant_id), changes);
  } else throw kitError(`Unsupported variant mutation ${input.operation}.`);
  specifications.unshift({ path: registry.path, contract: registry.contract, text, stage: 'registry' });
  return mutationPlan(media, book, `variant:${input.operation}`, specifications, hashText);
}

export async function planDefaultMutation(media, input, { hashText } = {}) {
  const book = mutationBook(media, input.book_id); const collection = mutationCollection(await collections(media, input.book_id), input.content_type, input.collection_id);
  if (!collection.parts[input.part]?.variants.some((entry) => entry.variant_id === input.variant_id)) throw kitError(`${input.variant_id} is not a ${input.collection_id}/${input.part} variant.`);
  const file = collection.registry_files.defaults; const original = await media.readText(file.path);
  const text = updateItem(file, original, encodeItemKey(input.collection_id, input.part), { default_variant_id: input.variant_id });
  return mutationPlan(media, book, 'default:change', [{ path: file.path, contract: file.contract, text, stage: 'registry' }], hashText);
}

export async function planCollectionMutation(media, input, { hashText } = {}) {
  const book = mutationBook(media, input.book_id); const models = await collections(media, input.book_id); const declaration = book.manifest.collections.find((entry) => entry.content_type === input.content_type);
  if (!declaration) throw kitError(`${input.book_id} does not declare ${input.content_type} collections.`);
  const sample = models.find((entry) => entry.content_type === input.content_type); if (!sample) throw kitError(`${input.content_type} has no registry model.`);
  const specifications = [];
  if (input.operation === 'change') {
    const collection = mutationCollection(models, input.content_type, input.collection_id); const file = collection.registry_files.collection; const original = await media.readText(file.path);
    const text = updateItem(file, original, input.collection_id, input.values);
    return mutationPlan(media, book, 'collection:change', [{ path: file.path, contract: file.contract, text, stage: 'registry' }], hashText);
  }
  if (input.operation !== 'add') throw kitError(`Unsupported collection mutation ${input.operation}.`);
  const collectionId = input.collection?.collection_id; if (!collectionId) throw kitError('A new collection requires collection_id.');
  const registry = sample.registry_files.collection; let registryText = await media.readText(registry.path);
  registryText = insertItem(registry, registryText, input.collection); specifications.push({ path: registry.path, contract: registry.contract, text: registryText, stage: 'registry' });
  const defaults = sample.registry_files.defaults; let defaultsText = await media.readText(defaults.path);
  for (const [partId, partInput] of Object.entries(input.parts || {})) {
    const variantRegistry = sample.registry_files.variants[partId]; if (!variantRegistry) throw kitError(`${input.content_type} does not declare part ${partId}.`);
    let variantText = specifications.find((entry) => entry.path === variantRegistry.path)?.text ?? await media.readText(variantRegistry.path);
    variantText = insertItem(variantRegistry, variantText, { collection_id: collectionId, variant_id: partInput.variant_id, ...variantValues(partInput) });
    const existing = specifications.find((entry) => entry.path === variantRegistry.path); if (existing) existing.text = variantText; else specifications.push({ path: variantRegistry.path, contract: variantRegistry.contract, text: variantText, stage: 'registry' });
    defaultsText = insertItem(defaults, defaultsText, { collection_id: collectionId, part: partId, default_variant_id: partInput.default_variant_id });
    specifications.push({ path: partInput.content_url, contract: partInput.contract, text: partInput.content_text ?? newFile(partInput.contract, partInput.content_url), stage: 'content' });
  }
  specifications.push({ path: defaults.path, contract: defaults.contract, text: defaultsText, stage: 'registry' });
  if (input.index) {
    specifications.push({ path: input.index.path, contract: input.index.contract, text: input.index.text ?? newFile(input.index.contract, input.index.path), stage: 'content' });
    const manifest = structuredClone(book.manifest); const target = manifest.collections.find((entry) => entry.content_type === input.content_type); target.indexes ||= {}; target.indexes[collectionId] = input.index.path;
    specifications.push({ path: book.manifestPath, contract: 'manifest', text: `${JSON.stringify(manifest, null, 2)}\n`, stage: 'manifest' });
  }
  return mutationPlan(media, book, 'collection:add', specifications, hashText);
}

function productPlanKey(row, fields) { return fields.map((field) => String(row[field] ?? '')).join('\u0000'); }
function productPlanText(headers, rows) { return `${headers.join('#')}\n${rows.map((row) => headers.map((header) => encode(String(row[header] ?? ''))).join('#')).join('\n')}${rows.length ? '\n' : ''}`; }
function productAssetLocation(media, path, requestedInventory = null) {
  const existing = media.fileIndex?.get(path);
  if (existing?.mountId && existing?.inventory) { if (requestedInventory && requestedInventory !== existing.inventory) throw kitError(`Cannot move an existing asset to another inventory.`, { code: 'invalid_inventory', path }); return { mountId: existing.mountId, inventory: existing.inventory }; }
  const mounts = media.catalog?.mounts || [];
  const matches = mounts.flatMap((mount) => (mount.prefixes || []).filter((prefix) => path.startsWith(prefix)).map((prefix) => ({ mount, length: prefix.length }))).sort((a, b) => b.length - a.length);
  const mount = matches[0]?.mount || (mounts.length === 1 ? mounts[0] : null);
  if (!mount) throw kitError(`No mount resolves ${path}.`, { code: 'invalid_mount', path });
  const parts = (mount.inventories?.length ? mount.inventories : (media.inventoryParts || []).filter((part) => !part.mountId || part.mountId === mount.mount_id));
  const selected = requestedInventory ? parts.find((part) => part.path === requestedInventory) : (parts.length === 1 ? parts[0] : null);
  if (requestedInventory && !selected) throw kitError(`Inventory ${requestedInventory} does not belong to the selected mount.`, { code: 'invalid_inventory', path });
  if (!selected) throw kitError(`Cannot select one inventory for ${path}.`, { code: 'ambiguous_inventory', path });
  return { mountId: mount.mount_id, inventory: selected.path };
}
function productPlanV2(media) {
  const config = stageAConfig(media);
  if (config?.schema_version !== 2) throw kitError('This operation requires product configuration v2.', { code: 'requires_product_config_v2' });
  return config;
}
async function productPlanFinalize(media, operation, specs, assets, removedHashes, hashText) {
  if (typeof hashText !== 'function') throw kitError('Mutation planning requires hashText(text).');
  const previous = media.stageAPlanWrites || []; const nextWrites = [...previous];
  for (const spec of specs) {
    const before = await media.readText(spec.path);
    const previousWrite = nextWrites.find((entry) => entry.path === spec.path);
    const write = Object.freeze({ path: spec.path, contract: spec.contract, stage: 'registry', text: spec.text, precondition: previousWrite?.precondition || Object.freeze({ hash: await hashText(before) }), postcondition: Object.freeze({ hash: await hashText(spec.text) }) });
    const index = nextWrites.findIndex((entry) => entry.path === spec.path);
    if (index < 0) nextWrites.push(write); else nextWrites[index] = write;
  }
  const nextAssets = [...(media.stageAPlanAssets || [])].filter((entry) => !(removedHashes || []).includes(entry.path));
  for (const asset of assets || []) {
    const previousAsset = nextAssets.find((entry) => entry.path === asset.path);
    const existing = media.fileIndex?.get(asset.path);
    const entry = Object.freeze({ ...asset, precondition: previousAsset?.precondition || (existing ? { hash: existing.hash } : { absent: true }) });
    const index = nextAssets.findIndex((item) => item.path === asset.path);
    if (index < 0) nextAssets.push(entry); else nextAssets[index] = entry;
  }
  const removedCardImageHashes = [...new Set([...(media.stageARemovedCardImageHashes || []), ...(removedHashes || [])])].filter((path) => !nextAssets.some((asset) => asset.path === path));
  const inventories = [...new Set([...nextWrites.map((entry) => media.fileIndex?.get(entry.path)?.inventory), ...nextAssets.map((entry) => productAssetLocation(media, entry.path, entry.inventory).inventory)].filter(Boolean))];
  const plan = { operation, writes: Object.freeze(nextWrites), assets: Object.freeze(nextAssets), removedCardImageHashes: Object.freeze(removedCardImageHashes), affected: Object.freeze({ runtime: Object.freeze([]), book_manifests: Object.freeze([]), inventories: Object.freeze(inventories), catalog: Object.freeze(['catalog.json']), activation: Object.freeze(['media.ver']) }), publishOrder: Object.freeze(['asset', 'registry', 'inventory', 'catalog.json', 'media.ver']) };
  const validation = await validateProductConfiguration(mutationSnapshot(media, plan));
  return Object.freeze({ ...plan, validation });
}
async function productRegistryMutation(media, input, options, definition) {
  const config = productPlanV2(media); const reference = config[definition.group];
  const rows = await stageARows(media, reference, definition.contract);
  const target = rows.find((row) => definition.keys.every((key) => row[key] === input[key]));
  if (!target) throw kitError('Unknown product configuration item.', { code: 'unknown_item', path: reference.path });
  const operation = input.operation || 'change';
  const values = input.values || {}; let assets = []; let removed = [];
  if (operation === 'move') {
    if (!definition.orderGroups || Object.keys(values).length || input.image !== undefined) throw kitError('This item cannot be moved with those values.', { code: 'invalid_field' });
    const siblings = rows.filter((row) => definition.orderGroups.every((field) => row[field] === target[field])).sort((a, b) => Number(a.order) - Number(b.order));
    const position = Number(input.position);
    if (!Number.isInteger(position) || position < 1 || position > siblings.length) throw kitError('Invalid position.', { code: 'invalid_field' });
    siblings.splice(siblings.indexOf(target), 1); siblings.splice(position - 1, 0, target); siblings.forEach((row, index) => { row.order = String(index + 1); });
  } else if (operation === 'change') {
    if (Object.keys(values).some((key) => !definition.fields.includes(key))) throw kitError('Unsupported product configuration field.', { code: 'invalid_field' });
    for (const [key, value] of Object.entries(values)) target[key] = String(value ?? '');
    if (Object.hasOwn(values, 'enabled') && !['true', 'false'].includes(target.enabled)) throw kitError('Invalid enabled value.', { code: 'invalid_field' });
    for (const prefix of ['default', 'journey']) if (definition.group === 'products' && (Object.hasOwn(values, `${prefix}_book_id`) !== Object.hasOwn(values, `${prefix}_experience_id`) || Boolean(target[`${prefix}_book_id`]) !== Boolean(target[`${prefix}_experience_id`]))) throw kitError(`Both ${prefix} identifiers are required.`, { code: 'invalid_field' });
    if (input.image !== undefined) {
      if (definition.group !== 'book_experiences') throw kitError('This item does not support a card image.', { code: 'invalid_field' });
      const oldPath = target.card_image_url;
      if (input.image === null) target.card_image_url = '';
      else {
        const image = input.image; const path = safeMediaPath(image.path);
        if (!path.startsWith('image/') || !/^[a-f0-9]{64}$/.test(String(image.hash || ''))) throw kitError('Invalid experience card image path or hash.', { code: 'invalid_field' });
        const result = checkMediaFileSize({ use: 'experience-card', mimeType: image.mime_type, sizeBytes: image.size });
        if (!result.ok) throw kitError(result.message, { code: result.code, path });
        target.card_image_url = path;
        assets = [{ path, contract: 'asset', mime_type: image.mime_type, size: image.size, hash: image.hash, ...(image.inventory ? { inventory: image.inventory } : {}) }];
      }
      if (oldPath && oldPath !== target.card_image_url && !rows.some((row) => row !== target && row.card_image_url === oldPath)) removed.push(oldPath);
    }
  } else throw kitError('Unsupported product mutation operation.', { code: 'invalid_field' });
  const before = await media.readText(reference.path);
  const headers = parseCsv({ path: reference.path, contract: definition.contract }, CONTRACTS[definition.contract], before).headers;
  const text = productPlanText(headers, rows);
  return productPlanFinalize(media, `${definition.operation}:${operation}`, text === before ? [] : [{ path: reference.path, contract: definition.contract, text }], assets, removed, options.hashText);
}
export async function planProductMutation(media, input, options = {}) {
  return productRegistryMutation(media, input, options, { group: 'products', contract: 'platform-products', operation: 'product', keys: ['product_id'], fields: ['enabled', 'default_book_id', 'default_experience_id', 'journey_book_id', 'journey_experience_id'], orderGroups: [] });
}
export async function planProductBookMutation(media, input, options = {}) {
  return productRegistryMutation(media, input, options, { group: 'product_books', contract: 'platform-product-books', operation: 'product-book', keys: ['product_id', 'book_id'], fields: ['enabled'], orderGroups: ['product_id'] });
}
export async function planProductBookExperienceMutation(media, input, options = {}) {
  return productRegistryMutation(media, input, options, { group: 'product_book_experiences', contract: 'platform-product-book-experiences', operation: 'product-book-experience', keys: ['product_id', 'book_id', 'experience_id'], fields: ['enabled'] });
}
export async function planBookExperienceMutation(media, input, options = {}) {
  return productRegistryMutation(media, input, options, { group: 'book_experiences', contract: 'platform-book-experiences', operation: 'book-experience', keys: ['book_id', 'experience_id'], fields: [], orderGroups: ['book_id'] });
}

export async function planLocalizedMetadataMutation(media, input, { hashText } = {}) {
  if (typeof hashText !== 'function') throw kitError('Mutation planning requires hashText(text).');
  const kinds = {
    product: { group: 'product_names', contract: 'platform-product-names', keys: ['product_id'], fields: ['name', 'short_name', 'description'] },
    book: { group: 'book_names', contract: 'platform-book-names', keys: ['book_id'], fields: ['name', 'short_name', 'description'] },
    experience: { group: 'experience_names', contract: 'platform-experience-names', keys: ['book_id', 'experience_id'], fields: ['name', 'kicker', 'note', 'description', 'features'] }
  };
  const kind = kinds[input?.entity]; const config = stageAConfig(media);
  if (!kind || !config) throw kitError('A supported entity and product configuration are required.');
  if (stageALanguageDiagnostics(media, input.language).length) throw kitError(`Unknown language ${input.language}.`, { code: 'unknown_language' });
  const reference = config[kind.group]?.[input.language];
  if (!reference) throw kitError(`No ${kind.group} file is declared for ${input.language}.`, { code: 'unknown_language' });
  const values = input.values || {};
  const allowed = config.schema_version === 1 ? (input.entity === 'experience' ? ['name'] : ['name', 'short_name']) : kind.fields;
  if (!Object.keys(values).length || Object.keys(values).some((name) => !allowed.includes(name))) throw kitError('Unsupported localized field.', { code: 'invalid_field' });
  if (input.language === 'en' && Object.hasOwn(values, 'name') && !String(values.name || '').trim()) throw kitError('English name cannot be blank.', { code: 'invalid_field' });
  const rows = await stageARows(media, reference, kind.contract);
  const key = kind.keys.map((field) => String(input[field] || '')).join(':');
  const source = input.entity === 'product' ? await stageARows(media, config.products, 'platform-products') : input.entity === 'book' ? await stageARows(media, config.product_books, 'platform-product-books') : await stageARows(media, config.book_experiences, 'platform-book-experiences');
  if (!source.some((row) => kind.keys.every((field) => row[field] === input[field]))) throw kitError(`Unknown entity ${key}.`, { code: 'unknown_item', path: reference.path });
  const file = { path: reference.path, contract: kind.contract };
  const before = await media.readText(reference.path);
  const exists = rows.some((row) => kind.keys.map((field) => row[field]).join(':') === key);
  let text;
  if (config.schema_version === 1) text = exists ? updateItem(file, before, key, values) : insertItem(file, before, { ...Object.fromEntries(kind.keys.map((field) => [field, input[field]])), ...values });
  else {
    const headers = parseCsv(file, CONTRACTS[kind.contract], before).headers;
    const target = rows.find((row) => kind.keys.map((field) => row[field]).join(':') === key);
    if (target) Object.assign(target, values); else rows.push({ ...Object.fromEntries(kind.keys.map((field) => [field, input[field]])), ...values });
    text = productPlanText(headers, rows);
  }
  const previous = media.stageAPlanWrites || [];
  const prior = previous.find((write) => write.path === reference.path);
  const write = Object.freeze({ path: reference.path, contract: kind.contract, stage: 'registry', text, precondition: prior?.precondition || Object.freeze({ hash: await hashText(before) }), postcondition: Object.freeze({ hash: await hashText(text) }) });
  const writes = [...previous.filter((entry) => entry.path !== write.path), write];
  const plan = { operation: 'localized-metadata:change', writes: Object.freeze(writes), assets: Object.freeze(media.stageAPlanAssets || []), removedCardImageHashes: Object.freeze(media.stageARemovedCardImageHashes || []), affected: Object.freeze({ runtime: Object.freeze([]), book_manifests: Object.freeze([]), inventories: Object.freeze([...new Set([...writes.map((entry) => media.fileIndex?.get(entry.path)?.inventory), ...(media.stageAPlanAssets || []).map((entry) => productAssetLocation(media, entry.path, entry.inventory).inventory)].filter(Boolean))]), catalog: Object.freeze(['catalog.json']), activation: Object.freeze(['media.ver']) }), publishOrder: Object.freeze([...(media.stageAPlanAssets?.length ? ['asset'] : []), 'registry', 'inventory', 'catalog.json', 'media.ver']) };
  const validation = await validateProductConfiguration(mutationSnapshot(media, plan));
  return Object.freeze({ ...plan, validation });
}

export function mutationSnapshot(media, plan) {
  const overlay = new Map(plan.writes.map((write) => [write.path, write.text])); const fileIndex = new Map(media.fileIndex); const encoder = new TextEncoder();
  for (const write of plan.writes) if (write.path !== media.catalogFile.path && !write.path.endsWith('/manifest.json')) {
    const current = fileIndex.get(write.path) || {}; fileIndex.set(write.path, Object.freeze({ ...current, path: write.path, contract: write.contract, hash: write.postcondition.hash, size: encoder.encode(write.text).length, mime_type: current.mime_type || (write.path.endsWith('.json') ? 'application/json' : 'text/csv'), media_type: current.media_type || write.path.split('/')[0], mountId: current.mountId || media.catalog.mounts[0]?.mount_id, inventory: current.inventory || media.inventoryParts[0]?.path }));
  }
  const originalAssets = new Map(media.stageAOriginalAssetEntries || []);
  for (const path of plan.removedCardImageHashes || []) if (originalAssets.has(path)) { const original = originalAssets.get(path); if (original) fileIndex.set(path, original); else fileIndex.delete(path); }
  for (const asset of plan.assets || []) { if (!originalAssets.has(asset.path)) originalAssets.set(asset.path, fileIndex.get(asset.path) || null); const current = fileIndex.get(asset.path) || {}; const location = productAssetLocation(media, asset.path, asset.inventory); fileIndex.set(asset.path, Object.freeze({ ...current, path: asset.path, contract: 'asset', hash: asset.hash, size: asset.size, mime_type: asset.mime_type, media_type: 'image', ...location })); }
  const books = media.books.map((book) => { const text = overlay.get(book.manifestPath); return text ? Object.freeze({ ...book, manifest: JSON.parse(text) }) : book; });
  const readText = async (path) => overlay.has(path) ? overlay.get(path) : media.readText(path);
  let catalog = media.catalog;
  const productPlan = plan.operation === 'localized-metadata:change' || /^(product|product-book|product-book-experience|book-experience):/.test(plan.operation);
  if (productPlan) {
    catalog = structuredClone(media.catalog);
    const update = (value) => { if (!value || typeof value !== 'object') return; if (value.path && value.hash) { const write = plan.writes.find((entry) => entry.path === value.path); if (write) value.hash = write.postcondition.hash; return; } for (const child of Object.values(value)) update(child); };
    update(catalog.product_config);
    if (catalog.product_config?.schema_version === 2) { catalog.product_config.card_image_hashes ||= {}; for (const path of plan.removedCardImageHashes || []) delete catalog.product_config.card_image_hashes[path]; for (const asset of plan.assets || []) catalog.product_config.card_image_hashes[asset.path] = asset.hash; }
  }
  return Object.freeze({ ...media, catalog, books: Object.freeze(books), fileIndex, readText, ...(productPlan ? { stageAPlanWrites: plan.writes, stageAPlanAssets: plan.assets || [], stageARemovedCardImageHashes: plan.removedCardImageHashes || [], stageAOriginalAssetEntries: originalAssets } : {}) });
}

export function readItems(file, text, { view = '' } = {}) {
  const contract = contractFor(file);
  if (contract.format === 'asset') return Object.freeze({ fields: Object.freeze([{ name: 'path', label: fieldLabel('path'), editable: false, type: 'path', required: true }]), items: Object.freeze([{ key: file.path, label: file.path, values: { path: file.path, media_type: MEDIA_EXTENSIONS[file.path.split('.').pop()?.toLowerCase()] || 'asset' }, problems: [] }]) });
  if (contract.format === 'json') { try { JSON.parse(text); } catch (error) { throw kitError(`${file.path} is not valid JSON: ${error.message}`, { path: file.path }); } return Object.freeze({ fields: Object.freeze([{ name: 'json', label: fieldLabel('json'), editable: fileEditable(file, contract), type: 'json', required: true }]), items: Object.freeze([{ key: file.path, label: file.path, values: { json: String(text) }, problems: [] }]) }); }
  if (view && !contract.views.includes(view)) throw kitError(`${file.path} has no ${view} view.`, { path: file.path });
  const table = parseCsv(file, contract, text);
  if (view === 'chapters' && !table.headers.includes('chapter_name')) throw kitError(`${file.path} uses the book chapter registry.`, { path: file.path });
  if (view === 'chapters') { const chapters = new Map(); for (const row of table.rows) { if (!chapters.has(row.cid)) chapters.set(row.cid, { key: row.cid, label: row.cid, values: { cid: row.cid, chapter_name: row.chapter_name }, problems: [] }); else if (chapters.get(row.cid).values.chapter_name !== row.chapter_name) chapters.get(row.cid).problems.push(`Chapter ${row.cid} has different chapter names.`); } return Object.freeze({ fields: Object.freeze([{ name: 'cid', label: fieldLabel('cid'), editable: false, type: 'text', required: true }, { name: 'chapter_name', label: fieldLabel('chapter_name'), editable: true, type: 'text', required: false }]), items: Object.freeze([...chapters.values()]) }); }
  const locked = [...(file?._productConfigVersion === 2 && ['platform-product-names', 'platform-book-names', 'platform-experience-names'].includes(contract.id) ? contract.key : contract.locked), ...(contract.id === 'composition' && table.headers.includes('order') ? ['order'] : []), ...(['source-master', 'localized-master'].includes(contract.id) && table.headers.includes('chapter_name') ? ['chapter_name'] : [])];
  return Object.freeze({ fields: Object.freeze(table.headers.map((name) => { const declaration = fieldDeclaration(contract, name); return { name, label: fieldLabel(name), editable: fileEditable(file, contract) && !locked.includes(name), type: declaration.type, required: declaration.required === true }; })), items: Object.freeze(table.rows.map((row) => ({ key: keyOf(contract, row), label: labelOf(contract, row), values: row, problems: [] }))) });
}

function assertEditable(file, contract) { if (!fileEditable(file, contract)) throw kitError(`${file.path} is generated or read-only and cannot be edited directly.`, { path: file.path }); }
export function updateItem(file, text, key, values, { view = '' } = {}) {
  const contract = contractFor(file); assertEditable(file, contract); if (contract.format === 'json') { JSON.parse(values?.json); return String(values.json); }
  const table = parseCsv(file, contract, text); const targets = table.rows.map((row, index) => ({ row, index })).filter(({ row }) => view === 'chapters' ? row.cid === key : keyOf(contract, row) === key); if (!targets.length) throw kitError(`${file.path} has no item ${key}.`, { path: file.path, key });
  if (view === 'chapters' && !table.headers.includes('chapter_name')) throw kitError(`${file.path} uses the book chapter registry.`, { path: file.path });
  const locked = [...(file?._productConfigVersion === 2 && ['platform-product-names', 'platform-book-names', 'platform-experience-names'].includes(contract.id) ? contract.key : contract.locked), ...(contract.id === 'composition' && table.headers.includes('order') ? ['order'] : []), ...(['source-master', 'localized-master'].includes(contract.id) && table.headers.includes('chapter_name') ? ['chapter_name'] : [])];
  const editable = view === 'chapters' ? ['chapter_name'] : table.headers.filter((name) => !locked.includes(name)); const changes = Object.entries(values || {}).map(([field, value]) => [field, String(value ?? '').replace(/\r\n?/g, '\n')]);
  for (const [field, value] of changes) { if (!table.headers.includes(field) && !(view === 'chapters' && field === 'chapter_name')) throw kitError(`${field} is not a field of ${file.path}.`, { path: file.path, key, field }); if (!editable.includes(field) && targets.some(({ row }) => row[field] !== value)) throw kitError(`${field} cannot be changed here.`, { path: file.path, key, field }); }
  const parsed = linesOf(text); let changed = false; for (const { index } of targets) { const line = parsed.lines[parsed.rowLines[index]]; const fields = line.text.split('#'); for (const [field, value] of changes) { const column = table.headers.indexOf(field); if (!editable.includes(field) || decode(fields[column]) === value) continue; try { fields[column] = encode(value); } catch (error) { throw kitError(error.message, { path: file.path, key, field }); } changed = true; } line.text = fields.join('#'); }
  const result = changed ? parsed.bom + parsed.lines.map((line) => line.text + line.end).join('') : String(text ?? ''); parseCsv(file, contract, result); return result;
}
export function insertItem(file, text, values, { after = '' } = {}) {
  const contract = contractFor(file); assertEditable(file, contract); if (contract.format !== 'csv') throw kitError(`${file.path} does not support record insertion.`, { path: file.path });
  const table = parseCsv(file, contract, text); const row = Object.fromEntries(table.headers.map((header) => [header, String(values?.[header] ?? '')])); const key = keyOf(contract, row); if (!key || table.rows.some((candidate) => keyOf(contract, candidate) === key)) throw kitError(`${file.path} already has item ${key}.`, { path: file.path, key });
  let encoded; try { encoded = table.headers.map((header) => encode(row[header])).join('#'); } catch (error) { throw kitError(error.message, { path: file.path, key }); }
  const parsed = linesOf(text); const ending = parsed.lines.find((line) => line.end)?.end || '\n'; const afterIndex = after ? table.rows.findIndex((candidate) => keyOf(contract, candidate) === after) : table.rows.length - 1; if (after && afterIndex < 0) throw kitError(`${file.path} has no item ${after}.`, { path: file.path, key: after }); const lineIndex = table.rows.length ? parsed.rowLines[afterIndex] : parsed.headerLine; if (!parsed.lines[lineIndex].end) parsed.lines[lineIndex].end = ending; parsed.lines.splice(lineIndex + 1, 0, { text: encoded, end: ending }); const result = parsed.bom + parsed.lines.map((line) => line.text + line.end).join(''); parseCsv(file, contract, result); return result;
}
export function removeItem(file, text, key) { const contract = contractFor(file); assertEditable(file, contract); if (contract.format !== 'csv') throw kitError(`${file.path} does not support record removal.`, { path: file.path }); const table = parseCsv(file, contract, text); const index = table.rows.findIndex((row) => keyOf(contract, row) === key); if (index < 0) throw kitError(`${file.path} has no item ${key}.`, { path: file.path, key }); const parsed = linesOf(text); parsed.lines.splice(parsed.rowLines[index], 1); const result = parsed.bom + parsed.lines.map((line) => line.text + line.end).join(''); parseCsv(file, contract, result); return result; }
export function newFile(contractId, path) { const contract = CONTRACTS[contractId]; if (!contract) throw kitError(`Unknown contract ${contractId}.`, { path }); if (contract.format === 'csv') { if (!contract.headers) throw kitError(`${contractId} requires a concrete header before creating a file.`, { path }); return `${contract.headers.join('#')}\n`; } if (contract.format === 'json') return '{}\n'; throw kitError('Assets are written by the caller.', { path }); }
function fieldProblem(path, key, name, message) { return Object.freeze({ path, key, field: name, message }); }
function validateFieldValue(path, key, name, value, declaration) {
  const text = String(value ?? ''); const type = declaration?.type || 'text';
  if (!text) return declaration?.required === false ? null : fieldProblem(path, key, name, `${name} is required.`);
  if (type === 'text' && /[\r\n]/.test(text)) return fieldProblem(path, key, name, `${name} must be single-line text.`);
  if (type === 'number' && !/^[1-9]\d*$/.test(text)) return fieldProblem(path, key, name, `${name} must be a positive integer.`);
  if (type === 'ms' && !/^\d+$/.test(text)) return fieldProblem(path, key, name, `${name} must be a non-negative integer.`);
  if (type === 'hash' && !/^[a-f0-9]{64}$/.test(text)) return fieldProblem(path, key, name, `${name} must be a SHA-256 hash.`);
  if (type === 'media-path') { try { safeMediaPath(text); } catch (error) { return fieldProblem(path, key, name, error.message); } }
  if (type === 'external-url') { try { const url = new URL(text); if (url.protocol !== 'https:') throw new Error(`${name} must use HTTPS.`); } catch (error) { return fieldProblem(path, key, name, error.message); } }
  if (type === 'enum' && declaration.values?.length && !declaration.values.includes(text)) return fieldProblem(path, key, name, `${name} must be one of ${declaration.values.join(', ')}.`);
  return null;
}
export function checkFile(file, text) {
  try {
    const contract = contractFor(file); const parsed = readItems(file, text); const problems = [];
    if (contract.id === 'deck') validateDeckDescriptor(JSON.parse(text));
    if (contract.id === 'platform-experience-config') validateStageAExperienceShape(JSON.parse(text), file.path);
    if (contract.format === 'csv') for (const item of parsed.items) {
      for (const name of Object.keys(item.values)) { const problem = validateFieldValue(file.path, item.key, name, item.values[name], fieldDeclaration(contract, name)); if (problem) problems.push(problem); }
      if (contract.id === 'ck4-contributors-registry') { const problem = portraitPathProblem(item.values, file.path); if (problem) problems.push(problem); }
    }
    return Object.freeze(problems);
  } catch (error) { return Object.freeze([{ path: error.path || file.path, key: error.key, field: error.field, message: error.message }]); }
}

// The book manifest declares the chapter structure and the language of each
// names file. Validate against the complete source master, not an experience's
// potentially curated sequence.
export function validateChapterRegistry({ chapters, names = {}, masters = {}, languages = [] }) {
  const problems = [];
  const add = (field, message) => problems.push(Object.freeze({ field, message }));
  const ids = new Set(); const orders = new Set();
  if (!chapters) return Object.freeze([{ field: 'chapters', message: 'A book with verses requires a chapter registry.' }]);
  for (const row of chapters.rows || []) {
    if (!row.cid || ids.has(row.cid)) add('cid', `Invalid or duplicate chapter ID ${row.cid || '(empty)'}.`);
    ids.add(row.cid);
    if (!/^[1-9]\d*$/.test(row.order) || orders.has(Number(row.order))) add('order', `Invalid or duplicate chapter order ${row.order}.`);
    orders.add(Number(row.order));
  }
  for (const [language, table] of Object.entries(names)) {
    if (!languages.includes(language)) add('language', `Unknown chapter language ${language}.`);
    const seen = new Set();
    for (const row of table.rows || []) {
      if (!ids.has(row.cid) || seen.has(row.cid)) add('cid', `Unknown or duplicate chapter ${row.cid} in ${language}.`);
      if (!String(row.name || '').trim() || /[\r\n]/.test(row.name)) add('name', `Chapter ${row.cid} requires a single-line name.`);
      seen.add(row.cid);
    }
  }
  for (const [language, table] of Object.entries(masters)) {
    const used = new Set();
    for (const row of table.rows || []) { used.add(row.cid); if (!ids.has(row.cid)) add('cid', `Verse ${row.sid} references unknown chapter ${row.cid} in ${language}.`); }
    for (const cid of ids) if (!used.has(cid)) add('cid', `Chapter ${cid} has no verse in ${language}.`);
  }
  return Object.freeze(problems);
}

export async function validateBookChapters(media, book, readText = media.readText) {
  const declaration = book?.manifest?.chapters;
  const masterPaths = book?.manifest?.runtime_view?.verses?.masters || {};
  const masters = {};
  for (const [language, path] of Object.entries(masterPaths)) {
    const file = collectionFile(media, path);
    masters[language] = parseCsv(file, contractFor(file), await readText(path));
  }
  if (!declaration) {
    const migrated = Object.values(masters).some((table) => !table.headers.includes('chapter_name'));
    return migrated ? Object.freeze([{ path: book.manifestPath, field: 'chapters', message: 'A book with chapter-free verse masters requires a chapter registry.' }]) : Object.freeze([]);
  }
  const chapterFile = collectionFile(media, declaration.structural);
  if (chapterFile.contract !== 'book-chapters') throw kitError(`${chapterFile.path} requires the book-chapters contract.`, { path: chapterFile.path });
  const chapters = parseCsv(chapterFile, contractFor(chapterFile), await readText(chapterFile.path));
  const names = {};
  for (const [language, path] of Object.entries(declaration.localized || {})) {
    const file = collectionFile(media, path);
    if (file.contract !== 'book-chapter-names') throw kitError(`${file.path} requires the book-chapter-names contract.`, { path: file.path });
    names[language] = parseCsv(file, contractFor(file), await readText(path));
  }
  return validateChapterRegistry({ chapters, names, masters, languages: validationRegistries(media).languages });
}

function updateGeneratedJson(text, update) { const value = JSON.parse(text); update(value); return `${JSON.stringify(value, null, 2)}\n`; }
export function addToManifest(manifestText, path, { hash = '', experience = '' } = {}) { const logical = safeMediaPath(path); return updateGeneratedJson(manifestText, (manifest) => { manifest.files ||= []; const entries = manifest.files.map((entry) => typeof entry === 'string' ? { path: entry, hash: '' } : entry); if (!entries.some((entry) => entry.path === logical)) entries.push({ path: logical, hash }); manifest.files = entries.sort((a, b) => a.path.localeCompare(b.path)); if (experience) { manifest.experiences = Array.isArray(manifest.experiences) ? manifest.experiences : []; let item = manifest.experiences.find((entry) => (typeof entry === 'string' ? entry : entry.id) === experience); if (!item || typeof item === 'string') { manifest.experiences = manifest.experiences.filter((entry) => entry !== experience); item = { id: experience, files: [] }; manifest.experiences.push(item); } if (!item.files.includes(logical)) item.files.push(logical); item.files.sort(); } }); }
export function removeFromManifest(manifestText, path, { experience = '' } = {}) { const logical = safeMediaPath(path); return updateGeneratedJson(manifestText, (manifest) => { if (!experience) manifest.files = (manifest.files || []).filter((entry) => (typeof entry === 'string' ? entry : entry.path) !== logical); for (const item of manifest.experiences || []) if (typeof item !== 'string' && (!experience || item.id === experience)) item.files = (item.files || []).filter((value) => value !== logical); }); }

async function mediaTextIndex(media, replacement = null) {
  const index = new Map();
  for (const book of media?.books || []) {
    if (!book.manifest) continue;
    for (const path of manifestPaths(book.manifest)) {
      if (!/\.(?:csv|json)$/i.test(path)) continue;
      index.set(path, replacement?.path === path ? replacement.text : await media.readText(path));
    }
  }
  return index;
}
function parsedRows(media, path, text) {
  const contract = CONTRACTS[media?.fileIndex?.get(path)?.contract];
  if (!contract || contract.format !== 'csv') return null;
  try { return { contract, table: parseCollectionTable(text, expectedHeaders(contract), path) }; } catch { return null; }
}
function workspaceTexts(workspace) { return (workspace?.products || []).flatMap((product) => Object.entries(product.productText || {}).map(([path, text]) => ({ path: `${product.path || product.id}/${path}`, text: String(text) }))); }
export function buildReferenceGraph(documents = []) {
  const references = []; const paths = new Set(documents.map((entry) => entry.path));
  for (const document of documents) for (const target of logicalReferences(document.text)) references.push(Object.freeze({ source: document.path, target, owner: document.owner || 'media', resolved: paths.has(target) }));
  const byTarget = new Map(); for (const reference of references) { if (!byTarget.has(reference.target)) byTarget.set(reference.target, []); byTarget.get(reference.target).push(reference); }
  return Object.freeze({ paths: Object.freeze([...paths].sort()), references: Object.freeze(references), related(path) { return Object.freeze([...(byTarget.get(path) || [])]); } });
}

export function planMove(graph, from, to, { retainUntil = '', retireAfterVersion = '' } = {}) {
  const source = safeMediaPath(from); const destination = safeMediaPath(to);
  if (source === destination) throw kitError('Move source and destination must differ.', { path: source });
  if (graph?.paths?.includes(destination)) throw kitError(`Move destination already exists: ${destination}.`, { path: destination });
  const references = graph?.related ? graph.related(source) : [];
  return Object.freeze({
    operation: 'move', from: source, to: destination,
    physical: Object.freeze([{ operation: 'copy', from: source, to: destination }, { operation: 'retire', path: source, retainUntil, retireAfterVersion }]),
    writes: Object.freeze(references.map((reference) => Object.freeze({ path: reference.source, replace: Object.freeze({ from: source, to: destination }) }))),
    publishOrder: Object.freeze(['secondary-mounts', 'primary-inventories', 'book-manifests', 'catalog.json', 'media.ver'])
  });
}
function productCollectionReferences(workspace) {
  const result = new Set();
  const visit = (value, key = '') => {
    if (Array.isArray(value)) {
      if (/Collections$|^verseCollections$/.test(key)) for (const item of value) { if (typeof item === 'string') result.add(item); }
      else value.forEach((item) => visit(item, key));
      return;
    }
    if (!value || typeof value !== 'object') return;
    for (const [name, item] of Object.entries(value)) {
      if ((name === 'collection' || name === 'verseCollection') && typeof item === 'string') result.add(item);
      else visit(item, name);
    }
  };
  for (const entry of workspaceTexts(workspace)) try { visit(JSON.parse(entry.text)); } catch {}
  return result;
}
function itemReferences(file, text, key) {
  const result = new Set(); const contract = contractFor(file);
  if (contract.format === 'json') for (const path of logicalReferences(text)) result.add(path);
  else if (contract.format === 'csv') {
    const table = parseCsv(file, contract, text); const row = table.rows.find((candidate) => keyOf(contract, candidate) === key);
    if (row) for (const value of Object.values(row)) if (isLogicalMediaPath(value)) result.add(value);
  }
  return result;
}
export async function related(media, file, key, { workspace = null } = {}) {
  const texts = await mediaTextIndex(media); const own = texts.get(file.path) ?? await media.readText(file.path);
  const references = [...itemReferences(file, own, key)].map((path) => ({ path }));
  const graph = buildReferenceGraph([...texts].map(([path, text]) => ({ path, text })).concat(workspaceTexts(workspace).map((entry) => ({ ...entry, owner: 'product' }))));
  const referencedBy = graph.related(file.path).filter((reference) => reference.source !== file.path).map((reference) => ({ path: reference.source, owner: reference.owner }));
  return Object.freeze({ file: file.path, key, references: Object.freeze(references), referencedBy: Object.freeze(referencedBy), workspace: Boolean(workspace) });
}
export async function checkSave(media, file, newText, { readText = media?.readText, exists = null, workspace = null } = {}) {
  const blocking = []; const pending = [];
  if (file?.generated || String(file?.path || '').includes('/runtime/')) blocking.push({ path: file.path, message: 'Generated runtime files cannot be edited directly; edit their canonical Content-Kit source.' });
  blocking.push(...checkFile(file, newText));
  if (blocking.length || typeof readText !== 'function') return Object.freeze({ blocking: Object.freeze(blocking), pending: Object.freeze(pending), workspace: Boolean(workspace), readText: Boolean(readText) });
  const originalText = await readText(file.path);
  if (file.contract?.startsWith('platform-')) {
    const isProductV2 = media.catalog?.product_config?.schema_version === 2;
    const allowed = (isProductV2 ? { 'platform-product-names': ['name', 'short_name', 'description'], 'platform-book-names': ['name', 'short_name', 'description'], 'platform-experience-names': ['name', 'kicker', 'note', 'description', 'features'], 'platform-products': ['enabled', 'order', 'default_book_id', 'default_experience_id', 'journey_book_id', 'journey_experience_id'], 'platform-product-books': ['enabled', 'order'], 'platform-product-book-experiences': ['enabled'], 'platform-book-experiences': ['order', 'card_image_url'] } : { 'platform-product-names': ['name', 'short_name'], 'platform-book-names': ['name', 'short_name'], 'platform-experience-names': ['name'] })[file.contract];
    if (!allowed) blocking.push({ path: file.path, message: 'Only localized names may be edited in Stage A.' });
    else {
      const contract = contractFor(file); const before = parseCsv(file, contract, originalText).rows; const parsedAfter = parseCsv(file, contract, newText); const after = parsedAfter.rows;
      const rowKey = (row) => contract.key.map((name) => row[name]).join(':');
      for (const row of before) {
        const next = after.find((candidate) => rowKey(candidate) === rowKey(row));
        if (!next) { blocking.push({ path: file.path, key: rowKey(row), message: 'Stage A cannot remove or change a metadata key.' }); continue; }
        for (const name of parsedAfter.headers.filter((field) => !contract.key.includes(field) && !allowed.includes(field))) if (row[name] !== next[name]) blocking.push({ path: file.path, key: rowKey(row), field: name, message: 'Only localized names may be edited in Stage A.' });
      }
      for (const row of after.filter((item) => !before.some((previous) => rowKey(previous) === rowKey(item)))) {
        if (isProductV2 && !['platform-product-names', 'platform-book-names', 'platform-experience-names'].includes(file.contract)) blocking.push({ path: file.path, key: rowKey(row), message: 'Creating product entities is not supported.' });
        else for (const name of parsedAfter.headers.filter((field) => !contract.key.includes(field) && !allowed.includes(field))) if (row[name]) blocking.push({ path: file.path, key: rowKey(row), field: name, message: 'This field cannot be edited.' });
      }
      if (!blocking.length) {
        const plan = { operation: 'localized-metadata:change', writes: [{ path: file.path, contract: file.contract, text: newText, precondition: { hash: await stageAHash(originalText) }, postcondition: { hash: await stageAHash(newText) } }] };
        const report = await validateProductConfiguration(mutationSnapshot({ ...media, readText }, plan));
        blocking.push(...report.blocking); pending.push(...report.warnings);
      }
    }
    return Object.freeze({ blocking: Object.freeze(blocking), pending: Object.freeze(pending), workspace: Boolean(workspace), readText: true });
  }
  const changedRead = (path) => path === file.path ? Promise.resolve(newText) : readText(path);
  for (const book of media.books || []) if (book.manifest && (book.manifest.chapters || ['source-master', 'localized-master'].includes(file.contract))) blocking.push(...await validateBookChapters(media, book, changedRead));
  const texts = await mediaTextIndex({ ...media, readText }, { path: file.path, text: newText });
  const declared = new Set((media.books || []).flatMap((book) => book.manifest ? manifestPaths(book.manifest) : []));
  const registries = new Map(); const catalogs = new Map();
  for (const [path, text] of texts) {
    const parsed = parsedRows(media, path, text); if (!parsed) continue;
    if (parsed.contract.role === 'registry') for (const row of parsed.table.rows) if (row.collection_id && row.catalog_url) {
      if (!registries.has(row.collection_id)) registries.set(row.collection_id, []);
      registries.get(row.collection_id).push(row.catalog_url);
    }
    if (parsed.contract.role === 'media-catalog') catalogs.set(path, { contract: parsed.contract, rows: parsed.table.rows });
  }
  for (const [path, text] of texts) for (const reference of logicalReferences(text)) {
    if (!declared.has(reference)) blocking.push({ path, message: `${path} references undeclared file ${reference}.` });
    else if (exists && CONTRACTS[media.fileIndex.get(reference)?.contract]?.format === 'asset' && !(await exists(reference))) blocking.push({ path, message: `Referenced asset does not exist: ${reference}.` });
  }
  const usedCatalogRows = new Set();
  for (const [path, text] of texts) {
    const parsed = parsedRows(media, path, text); if (!parsed || parsed.contract.role !== 'composition') continue;
    for (const row of parsed.table.rows) {
      const pairs = parsed.table.headers.filter((header) => header.endsWith('_collection')).map((header) => [row[header], row[`${header.slice(0, -11)}_order`]]) ;
      if (row.collection) pairs.push([row.collection, row.asset_order]);
      for (const [collection, order] of pairs) {
        if (!collection) continue; const candidates = registries.get(collection) || [];
        const match = candidates.find((catalogPath) => catalogs.get(catalogPath)?.rows.some((candidate) => candidate.sid === row.sid && String(candidate.order) === String(order)));
        if (!match) blocking.push({ path, key: row.sid, message: `${path} references missing ${collection} item ${row.sid}:${order}.` });
        else usedCatalogRows.add(`${match}\n${row.sid}:${order}`);
      }
    }
  }
  const parsedNew = parsedRows(media, file.path, newText); const parsedOld = originalText ? parsedRows(media, file.path, originalText) : null;
  if (parsedNew?.contract.role === 'registry' && parsedOld) {
    const current = new Set(parsedNew.table.rows.map((row) => row.collection_id)); const removed = parsedOld.table.rows.map((row) => row.collection_id).filter((id) => !current.has(id));
    const productReferences = productCollectionReferences(workspace);
    for (const id of removed) if (productReferences.has(id)) blocking.push({ path: file.path, key: id, message: `Collection ${id} is still referenced by product configuration.` });
  }
  if (parsedNew?.contract.role === 'media-catalog') for (const row of parsedNew.table.rows) {
    const rowKey = keyOf(parsedNew.contract, row); if (!usedCatalogRows.has(`${file.path}\n${rowKey}`)) pending.push({ path: file.path, key: rowKey, message: `Item ${rowKey} is currently unused.` });
  }
  return Object.freeze({ blocking: Object.freeze(blocking), pending: Object.freeze(pending), workspace: Boolean(workspace), readText: true });
}

function logicalReferences(text) {
  const result = new Set();
  const add = (value) => { if (typeof value === 'string' && value.includes('/') && isLogicalMediaPath(value)) result.add(value); };
  const source = String(text || '');
  try {
    const visit = (value) => { if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value === 'object') Object.values(value).forEach(visit); else add(value); };
    visit(JSON.parse(source));
  } catch {
    const lines = source.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean); lines.shift();
    for (const line of lines) for (const value of line.split('#')) add(decode(value));
  }
  return result;
}
async function completeBookInventory(manifest, readText) {
  const paths = new Set(manifestPaths(manifest)); const pending = [...paths];
  while (pending.length) {
    const path = pending.shift();
    if (!/\.(?:csv|json)$/i.test(path)) continue;
    let text; try { text = await readText(path); } catch { continue; }
    for (const reference of logicalReferences(text)) if (!paths.has(reference)) { paths.add(reference); pending.push(reference); }
  }
  return [...paths].sort();
}
function experienceMembership(manifest, paths, workspace) {
  const original = new Map((manifest.experiences || []).filter((entry) => typeof entry === 'object').map((entry) => [entry.id, entry]));
  const existing = new Map((manifest.experiences || []).map((entry) => [typeof entry === 'string' ? entry : entry.id, typeof entry === 'string' ? [] : [...(entry.files || [])]]));
  for (const path of paths) {
    const id = path.match(/\/experience\/([^/]+)\//)?.[1]; if (id && existing.has(id) && !existing.get(id).includes(path)) existing.get(id).push(path);
  }
  for (const product of workspace?.products || []) for (const experience of product.config?.experiences || []) {
    if (!existing.has(experience.id)) continue;
    const texts = Object.entries(product.productText || {}).filter(([path]) => path.includes(`/experiences/${experience.id}/`)).map(([, text]) => text);
    for (const text of texts) for (const reference of logicalReferences(text)) if (paths.includes(reference) && !existing.get(experience.id).includes(reference)) existing.get(experience.id).push(reference);
  }
  return [...existing].map(([id, files]) => ({ ...(original.get(id) || {}), id, files: files.sort() })).sort((a, b) => a.id.localeCompare(b.id));
}
function csvText(headers, rows) { return `${headers.join('#')}\n${rows.map((row) => headers.map((header) => encode(row[header] ?? '')).join('#')).join('\n')}${rows.length ? '\n' : ''}`; }
function languageValue(value) { return Array.isArray(value) ? value.join('-') : value === 'none' ? '' : String(value || ''); }
function defaultVariant(collection, part) { const value = collection.parts[part]; return value?.variants.find((variant) => variant.variant_id === value.default_variant_id) || value?.variants[0]; }
function localizedVariant(collection, part, language) { return collection.parts[part]?.variants.find((variant) => Array.isArray(variant.attributes.languages) && variant.attributes.languages.includes(language)); }
function metadataValues(collection, language = 'en') { return localizedVariant(collection, 'collection-metadata', language)?.items[0]?.values || collection.parts['collection-metadata']?.variants[0]?.items[0]?.values || {}; }
function contributorCredit(collection, variant, contributorNames) {
  const contributorIds = collection.contributors.length
    ? collection.contributors
    : (Array.isArray(variant?.attributes.voice) ? variant.attributes.voice : []);
  return contributorIds.map((id) => contributorNames.get(id) || id).join(', ');
}
async function runtimeProjection(media, book) {
  const output = new Map(); const runtime = book.manifest.runtime_view || {}; const models = await collections(media, book.id);
  const byType = (type) => models.filter((collection) => collection.content_type === type);
  const verse = byType('verse')[0];
  if (verse && runtime.registries?.verses) {
    output.set(runtime.registries.verses.structural, csvText(STRUCTURAL_VERSE_REGISTRY_HEADERS, [{ collection_id: verse.collection_id, order: '1', enabled: 'true', path: verse.collection_id, catalog_url: runtime.verses.catalog }]));
    for (const [language, target] of Object.entries(runtime.registries.verses.localized || {})) {
      const source = localizedVariant(verse, 'collection-metadata', language)?.content_url;
      if (source) output.set(target, await media.readText(source));
    }
  }
  const contributorNames = new Map((media.registries.contributors?.rows || []).map((row) => [row.contributor_id, row.name]));
  if (runtime.registries?.audio) output.set(runtime.registries.audio, csvText(AUDIO_REGISTRY_HEADERS, byType('audio').map((collection) => {
    const variant = defaultVariant(collection, 'recording'); const meta = metadataValues(collection);
    return { collection_id: collection.collection_id, title: meta.title || collection.collection_id, contributor: contributorCredit(collection, variant, contributorNames), language: languageValue(variant?.attributes.languages), catalog_url: variant?.content_url || '', cue_purpose_url: '', cue_url: '', attribution: meta.attribution || '', license: collection.license, source: collection.source };
  })));
  if (runtime.registries?.images) output.set(runtime.registries.images, csvText(['collection_id', 'title', 'catalog_url', 'metadata_en_url', 'metadata_kn_url', 'attribution', 'license', 'source'], byType('image').map((collection) => {
    const meta = metadataValues(collection); return { collection_id: collection.collection_id, title: meta.title || collection.collection_id, catalog_url: defaultVariant(collection, 'image')?.content_url || '', metadata_en_url: localizedVariant(collection, 'metadata', 'en')?.content_url || '', metadata_kn_url: localizedVariant(collection, 'metadata', 'kn')?.content_url || '', attribution: meta.attribution || '', license: collection.license, source: collection.source };
  })));
  if (runtime.registries?.text) {
    output.set(runtime.registries.text, csvText(['collection_id', 'title', 'catalog_url', 'master_en_url', 'master_kn_url', 'attribution', 'license', 'source'], byType('question').map((collection) => {
      const meta = metadataValues(collection); return { collection_id: collection.collection_id, title: meta.title || collection.collection_id, catalog_url: collection.item_index?.path || '', master_en_url: localizedVariant(collection, 'text', 'en')?.content_url || '', master_kn_url: localizedVariant(collection, 'text', 'kn')?.content_url || '', attribution: meta.attribution || '', license: collection.license, source: collection.source };
    })));
  }
  if (runtime.registries?.deck) output.set(runtime.registries.deck, csvText(DECK_REGISTRY_HEADERS, byType('deck').map((collection) => {
    const meta = metadataValues(collection); return { collection_id: collection.collection_id, title: meta.title || collection.collection_id, provider: 'Google', language: languageValue(defaultVariant(collection, 'presentation')?.attributes.languages), catalog_url: defaultVariant(collection, 'presentation')?.content_url || '', attribution: meta.attribution || '', license: collection.license, source: collection.source };
  })));
  return output;
}
export async function publish(media, { readText, hashOf, workspace = null, releaseLabel = '', updatedAt = new Date().toISOString() } = {}) {
  if (typeof readText !== 'function' || typeof hashOf !== 'function') throw kitError('publish requires readText and hashOf functions.'); const writes = []; const changed = []; const blocking = []; const pending = []; const catalog = structuredClone(media.catalog);
  blocking.push(...(media.problems || []));
  for (const asset of media.stageAPlanAssets || []) {
    try {
      const actual = String(await hashOf(asset.path, null)).toLowerCase();
      if (actual !== asset.hash) blocking.push({ path: asset.path, code: 'hash_mismatch', message: 'Staged asset hash does not match its bytes.' });
    } catch (error) { blocking.push({ path: asset.path, code: 'missing_asset', message: error.message }); }
  }
  try {
    if (compareKitVersions(catalog.minimum_kit_version, KIT_VERSION) > 0) throw new Error('The minimum exceeds the Content-Kit version in use.');
  } catch (error) { blocking.push({ path: 'catalog.json', field: 'minimum_kit_version', message: error.message }); }
  const productValidation = await validateProductConfiguration({ ...media, readText });
  blocking.push(...productValidation.blocking); pending.push(...productValidation.warnings);
  for (const book of media.books) {
    if (!book.manifest) { blocking.push(...book.problems); continue; }
    blocking.push(...await validateBookChapters(media, book, readText));
    for (const experience of book.manifest.experiences || []) if (experience.navigation) {
      try {
        const report = await validateNavigationViews({ ...media, readText }, book.id, experience.id);
        blocking.push(...report.errors.map((message) => ({ path: experience.navigation.views, message })));
        pending.push(...report.warnings.map((warning) => ({ path: experience.navigation.views, ...warning })));
      } catch (error) { blocking.push({ path: error.path || experience.navigation.views, message: error.message }); }
    }
    const manifest = structuredClone(book.manifest); const generated = await runtimeProjection({ ...media, readText }, book); const paths = await completeBookInventory(manifest, readText); const entries = [];
    for (const [path, text] of generated) { const old = await readText(path); if (old !== text) { writes.push({ path, text }); changed.push(path); } }
    for (const path of paths) { let hash; try { hash = String(await hashOf(path, generated.get(path) ?? null)).toLowerCase(); } catch (error) { blocking.push({ path, message: error.message }); continue; } if (!/^[a-f0-9]{64}$/.test(hash)) { blocking.push({ path, message: 'SHA-256 hash must be 64 lowercase hexadecimal characters.' }); continue; } entries.push({ path, hash }); }
    delete manifest.schema_version; manifest.content_kit_version = KIT_VERSION; manifest.files = entries; manifest.experiences = experienceMembership(manifest, paths, workspace); manifest.content_version = releaseLabel || manifest.content_version;
    const oldText = await readText(book.manifestPath); const withoutTimestamp = `${JSON.stringify(manifest, null, 2)}\n`;
    if (withoutTimestamp !== oldText) manifest.updated_at = updatedAt;
    const text = `${JSON.stringify(manifest, null, 2)}\n`; if (text !== oldText) { writes.push({ path: book.manifestPath, text }); changed.push(book.manifestPath); }
    const manifestHash = String(await hashOf(book.manifestPath, text)).toLowerCase(); const catalogBook = catalog.books.find((entry) => entry.book_id === book.id); catalogBook.manifest_hash = manifestHash;
  }
  if (media.stageAPlanWrites?.length || media.stageAPlanAssets?.length || media.stageARemovedCardImageHashes?.length) {
    for (const part of media.inventoryParts || []) {
      const inventory = structuredClone(part.value);
      const entries = [];
      for (const entry of media.fileIndex.values()) {
        if (entry.inventory !== part.path) continue;
        const { mountId, inventory: inventoryPath, _productConfigVersion, ...stored } = entry;
        const generated = writes.find((write) => write.path === entry.path);
        if (generated) { stored.hash = String(await hashOf(entry.path, generated.text)).toLowerCase(); stored.size = new TextEncoder().encode(generated.text).length; }
        entries.push(stored);
      }
      entries.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
      inventory.files = entries; inventory.content_kit_version = KIT_VERSION;
      const text = `${JSON.stringify(inventory, null, 2)}\n`;
      const before = await readText(part.path);
      if (text !== before) { writes.push({ path: part.path, text }); changed.push(part.path); }
      const hash = String(await hashOf(part.path, text)).toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(hash)) { blocking.push({ path: part.path, message: 'SHA-256 hash must be 64 lowercase hexadecimal characters.' }); continue; }
      const mount = catalog.mounts.find((item) => item.mount_id === part.mountId);
      const declaration = mount?.inventories?.find((item) => item.path === part.path);
      if (!declaration) blocking.push({ path: part.path, message: 'Inventory is not declared in its mount.' }); else declaration.hash = hash;
    }
  }
  delete catalog.schema_version; catalog.content_kit_version = KIT_VERSION; catalog.content_version = releaseLabel || catalog.content_version;
  for (const mount of catalog.mounts || []) if (!mount.prefixes?.length) delete mount.prefixes;
  const oldCatalog = await readText('catalog.json'); const withoutTimestamp = `${JSON.stringify(catalog, null, 2)}\n`; if (withoutTimestamp !== oldCatalog) catalog.updated_at = updatedAt;
  const catalogText = `${JSON.stringify(catalog, null, 2)}\n`; if (catalogText !== oldCatalog) { writes.push({ path: 'catalog.json', text: catalogText }); changed.push('catalog.json'); }
  return Object.freeze({ writes: Object.freeze(writes), assets: Object.freeze(media.stageAPlanAssets || []), changed: Object.freeze(changed), problems: Object.freeze({ blocking: Object.freeze(blocking), pending: Object.freeze(pending) }), workspace: Boolean(workspace) });
}
