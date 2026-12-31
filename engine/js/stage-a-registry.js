import { parseCollectionTable } from './player/collection-data.js';

// These root registries are shared by the reader and Content-Kit. Reading
// them requires neither a book manifest nor the Media inventory.
export const STAGE_A_REGISTRY_HEADERS = Object.freeze({
  products: Object.freeze(['product_id', 'enabled', 'order', 'source_language', 'default_content_language', 'content_languages', 'default_book_id', 'default_experience_id', 'journey_book_id', 'journey_experience_id']),
  product_books: Object.freeze(['product_id', 'book_id', 'enabled', 'order']),
  book_experiences: Object.freeze(['book_id', 'experience_id', 'template_id', 'enabled', 'order']),
  product_names: Object.freeze(['product_id', 'name', 'short_name', 'description']),
  book_names: Object.freeze(['book_id', 'name', 'short_name', 'description']),
  experience_names: Object.freeze(['book_id', 'experience_id', 'name', 'kicker', 'note', 'description', 'features'])
});

export const STAGE_B_BOOK_EXPERIENCE_HEADERS = Object.freeze(['book_id', 'experience_id', 'template_id', 'order', 'card_image_url']);
export const STAGE_B_PRODUCT_BOOK_EXPERIENCE_HEADERS = Object.freeze(['product_id', 'book_id', 'experience_id', 'enabled']);

export function validateStageARegistries({ catalog, files }) {
  const blocking = []; const warnings = []; const config = catalog?.product_config;
  const add = (message, path = 'catalog.json') => blocking.push({ code: 'invalid_configuration', path, message });
  if (!config) return { blocking, warnings };
  const isV2 = config.schema_version === 2;
  const allowed = ['schema_version', ...Object.keys(STAGE_A_REGISTRY_HEADERS), ...(isV2 ? ['product_book_experiences', 'card_image_hashes'] : [])];
  if (![1, 2].includes(config.schema_version) || Object.keys(config).some((key) => !allowed.includes(key))) { add('Invalid product configuration declaration.'); return { blocking, warnings }; }
  if (isV2) {
    const hashes = config.card_image_hashes;
    if (!hashes || typeof hashes !== 'object' || Array.isArray(hashes)) add('Invalid card image hash map.');
    else for (const [path, hash] of Object.entries(hashes)) {
      const parts = path.split('/');
      if (parts[0] !== 'image' || parts.length < 2 || parts.some((part) => !part || part === '.' || part === '..') || path.includes('\\') || !/^[a-f0-9]{64}$/.test(String(hash))) add(`Invalid card image hash for ${path}.`);
    }
  }
  const read = (reference, kind) => {
    if (!reference || Object.keys(reference).some((key) => !['path', 'hash'].includes(key)) || !/^registry\/.+/.test(reference.path || '') || !/^[a-f0-9]{64}$/.test(reference.hash || '')) { add(`Invalid ${kind} reference.`); return []; }
    try {
      if (!files.has(reference.path)) throw new Error(`Missing ${reference.path}.`);
      const headers = kind === 'product_book_experiences' ? STAGE_B_PRODUCT_BOOK_EXPERIENCE_HEADERS : (isV2 && kind === 'book_experiences' ? STAGE_B_BOOK_EXPERIENCE_HEADERS : STAGE_A_REGISTRY_HEADERS[kind]);
      return parseCollectionTable(files.get(reference.path), headers, reference.path).rows;
    } catch (error) { add(error.message, reference.path); return []; }
  };
  const products = read(config.products, 'products');
  const links = read(config.product_books, 'product_books');
  const experiences = read(config.book_experiences, 'book_experiences');
  if (isV2 && config.card_image_hashes && typeof config.card_image_hashes === 'object') for (const row of experiences) if (row.card_image_url && !/^[a-f0-9]{64}$/.test(String(config.card_image_hashes[row.card_image_url] || ''))) add(`Missing card image hash for ${row.card_image_url}.`, config.book_experiences?.path);
  const associations = isV2 ? read(config.product_book_experiences, 'product_book_experiences') : null;
  const validateOrder = (rows, fields, groups, path) => {
    const keys = new Set(); const orders = new Set();
    for (const row of rows) {
      const key = fields.map((field) => row[field]).join(':'); const orderKey = [...groups.map((field) => row[field]), row.order].join(':');
      if (fields.some((field) => !row[field]) || keys.has(key)) add(`Missing or duplicate identifier ${key}.`, path);
      if (!/^[1-9]\d*$/.test(row.order) || orders.has(orderKey)) add(`Invalid or duplicate order ${row.order}.`, path);
      if (Object.hasOwn(row, 'enabled') && !['true', 'false'].includes(row.enabled)) add(`Invalid enabled value ${row.enabled}.`, path);
      keys.add(key); orders.add(orderKey);
    }
  };
  validateOrder(products, ['product_id'], [], config.products?.path);
  validateOrder(links, ['product_id', 'book_id'], ['product_id'], config.product_books?.path);
  validateOrder(experiences, ['book_id', 'experience_id'], ['book_id'], config.book_experiences?.path);
  if (associations) {
    const seen = new Set();
    for (const row of associations) {
      const key = [row.product_id, row.book_id, row.experience_id].join('\u0000');
      if (seen.has(key) || !links.some((link) => link.product_id === row.product_id && link.book_id === row.book_id) || !experiences.some((entry) => entry.book_id === row.book_id && entry.experience_id === row.experience_id) || !['true', 'false'].includes(row.enabled)) add('Invalid or duplicate product/book/experience association.', config.product_book_experiences?.path);
      seen.add(key);
    }
    for (const link of links) for (const entry of experiences.filter((item) => item.book_id === link.book_id)) if (!associations.some((row) => row.product_id === link.product_id && row.book_id === link.book_id && row.experience_id === entry.experience_id)) warnings.push({ code: 'not_offered', path: config.product_book_experiences?.path, message: `Experience ${link.product_id}/${link.book_id}/${entry.experience_id} is not offered.` });
    for (const row of products.filter((item) => item.enabled === 'true')) if (!links.some((link) => link.product_id === row.product_id && link.enabled === 'true' && associations.some((entry) => entry.product_id === row.product_id && entry.book_id === link.book_id && entry.enabled === 'true'))) warnings.push({ code: 'empty_product', path: config.products?.path, message: `Enabled product ${row.product_id} has no available experiences.` });
  }
  const bookIds = new Set((catalog.books || []).map((book) => book.book_id));
  for (const row of links) if (!products.some((product) => product.product_id === row.product_id) || !bookIds.has(row.book_id)) add('Unknown product or book association.', config.product_books?.path);
  for (const row of experiences) if (!bookIds.has(row.book_id) || !row.template_id) add('Unknown book or missing template.', config.book_experiences?.path);
  for (const row of products) {
    const languages = String(row.content_languages || '').split(',').map((value) => value.trim()).filter(Boolean);
    if (!row.source_language || !row.default_content_language || !languages.includes(row.default_content_language) || new Set(languages).size !== languages.length) add('Product source and default languages must be present, and the default must be supported.', config.products?.path);
  }
  for (const row of products) for (const prefix of ['default', 'journey']) {
    const book = row[`${prefix}_book_id`]; const experience = row[`${prefix}_experience_id`];
    if (Boolean(book) !== Boolean(experience) || (book && (!links.some((link) => link.product_id === row.product_id && link.book_id === book && (isV2 || link.enabled === 'true')) || !experiences.some((entry) => entry.book_id === book && entry.experience_id === experience && (isV2 || entry.enabled === 'true')) || (isV2 && !associations.some((entry) => entry.product_id === row.product_id && entry.book_id === book && entry.experience_id === experience))))) add(`Invalid ${prefix} experience.`, config.products?.path);
  }
  for (const [kind, keys, source] of [['product_names', ['product_id'], products], ['book_names', ['book_id'], links], ['experience_names', ['book_id', 'experience_id'], experiences]]) {
    const names = config[kind];
    if (!names || typeof names !== 'object' || Array.isArray(names) || !names.en) { add(`Missing English ${kind} registry.`); continue; }
    for (const [language, reference] of Object.entries(names)) {
      const rows = read(reference, kind); const seen = new Set();
      for (const row of rows) {
        const key = keys.map((field) => row[field]).join(':');
        if (seen.has(key) || !source.some((entry) => keys.every((field) => entry[field] === row[field]))) add(`Duplicate or unknown name ${key}.`, reference.path);
        if (language === 'en' && !String(row.name || '').trim()) add(`Blank English name ${key}.`, reference.path);
        seen.add(key);
      }
      if (language === 'en') for (const row of source) { const key = keys.map((field) => row[field]).join(':'); if (!seen.has(key)) add(`Missing English name ${key}.`, reference.path); }
    }
  }
  return { blocking, warnings };
}

function stageAValidationError(message, details) { return Object.assign(new Error(message), details); }
function stageAObjectKeys(value, allowed, path, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw stageAValidationError(`${label} must be an object.`, { code: 'invalid_configuration', path });
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length) throw stageAValidationError(`${label} contains unknown fields: ${unknown.join(', ')}.`, { code: 'invalid_configuration', path });
}
export function validateStageAExperienceShape(configuration, path) {
  stageAObjectKeys(configuration, ['id', 'schemaVersion', 'verseCollection', 'languages', 'bindings', 'fallbacks', 'resources', 'presentation'], path, 'Experience configuration');
  stageAObjectKeys(configuration.bindings || {}, Object.keys(configuration.bindings || {}), path, 'bindings');
  for (const [slot, binding] of Object.entries(configuration.bindings || {})) stageAObjectKeys(binding, ['contentType', 'part', 'collection', 'collections', 'resource', 'collectionField', 'orderField', 'followsProfileLanguage', 'variantPreferences', 'renditionPreferences'], path, `binding ${slot}`);
  if (configuration.fallbacks) for (const [name, fallback] of Object.entries(configuration.fallbacks)) stageAObjectKeys(fallback, ['collection', 'sid', 'order'], path, `fallback ${name}`);
  if (configuration.resources) stageAObjectKeys(configuration.resources, ['audio', 'images', 'sequence', 'decks', 'illustrations', 'contemplations', 'media'], path, 'resources');
  if (configuration.presentation) {
    stageAObjectKeys(configuration.presentation, ['textAlignment', 'panels'], path, 'presentation');
    for (const panel of configuration.presentation.panels || []) stageAObjectKeys(panel, ['id', 'binding', 'fields', 'userSelectable'], path, 'panel');
  }
  if (!String(configuration.id || '').trim() || !String(configuration.verseCollection || '').trim() || !Number.isInteger(configuration.schemaVersion) || !Array.isArray(configuration.languages)) throw stageAValidationError('Experience configuration requires id, schemaVersion, verseCollection and languages.', { code: 'invalid_configuration', path });
  return configuration;
}
