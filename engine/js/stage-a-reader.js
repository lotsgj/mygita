import { normalizePanels } from './language-model.js';
import { parseCollectionTable } from './player/collection-data.js';
import { STAGE_A_REGISTRY_HEADERS, validateStageAExperienceShape } from './stage-a-registry.js';
import { verifyStageAProductSnapshot } from './media-source.js';

// Only remote sources can restore a saved catalog. A selected local folder must
// always be read anew so edits in Media Admin are not masked by a same-name cache.
export async function readCachedStageAProductConfiguration({ source, storage = null, cacheKey = 'mygita-product-config', verifySnapshot = verifyStageAProductSnapshot } = {}) {
  if (typeof source?.restoreProductConfiguration !== 'function') return null;
  try {
    const saved = JSON.parse(storage?.getItem(cacheKey) || 'null');
    if (!saved || !Array.isArray(saved.files)) return null;
    const snapshot = await verifySnapshot({ catalog: saved.catalog, files: new Map(saved.files) });
    if (!source.restoreProductConfiguration(snapshot)) return null;
    return { status: 'cached', readerAuthority: 'app', snapshot };
  } catch (_) { return null; }
}

// Stage A never changes reader-facing configuration; a bad Media snapshot
// falls back to a validated on-device snapshot or to the app configuration.
export async function readStageAProductConfiguration({ source, storage = null, cacheKey = 'mygita-product-config', verifySnapshot = verifyStageAProductSnapshot, validateSnapshot = null } = {}) {
  try {
    const catalog = await source.loadCatalog();
    if (!catalog.product_config) return { status: 'legacy', readerAuthority: 'app', snapshot: null };
    const snapshot = await source.stageProductConfiguration(catalog);
    const diagnostics = validateSnapshot ? await validateSnapshot(snapshot) : [];
    source.productConfiguration = snapshot;
    try { storage?.setItem(cacheKey, JSON.stringify({ catalog: snapshot.catalog, files: [...snapshot.files] })); } catch (_) {}
    return { status: 'fresh', readerAuthority: 'app', snapshot, diagnostics };
  } catch (error) {
    if (error?.code === 'KIT_UPDATE_REQUIRED') throw error;
    try {
      const saved = JSON.parse(storage?.getItem(cacheKey) || 'null');
      if (saved && Array.isArray(saved.files)) {
        const snapshot = await verifySnapshot({ catalog: saved.catalog, files: new Map(saved.files) });
        source.productConfiguration = snapshot;
        return { status: 'cached', readerAuthority: 'app', snapshot, error };
      }
    } catch (_) {}
    return { status: 'app-fallback', readerAuthority: 'app', snapshot: null, error };
  }
}

// Compare structural data only. Localized names intentionally remain outside
// the comparison while app-owned values control Stage A's reader experience.
export function compareStageAStructure(snapshot, products = []) {
  const config = snapshot?.catalog?.product_config; const files = snapshot?.files;
  if (!config || !(files instanceof Map)) return [];
  const rows = (name) => parseCollectionTable(files.get(config[name].path), STAGE_A_REGISTRY_HEADERS[name], config[name].path).rows;
  const mediaProducts = rows('products'); const links = rows('product_books'); const experiences = rows('book_experiences'); const problems = [];
  const add = (productId, field, message) => problems.push({ product_id: productId, field, message });
  const sorted = (values) => [...values].sort().join(',');
  for (const [index, product] of products.entries()) {
    if (!product.config) continue;
    const row = mediaProducts.find((item) => item.product_id === product.id);
    if (!row) { add(product.id, 'product_id', 'Product is missing in Media.'); continue; }
    if (row.enabled !== 'true' || Number(row.order) !== Number(product.order || index + 1)) add(product.id, 'order', 'Product availability or order differs.');
    const langs = product.config.languages || {};
    if (row.source_language !== langs.source || row.default_content_language !== langs.defaultContent || sorted(String(row.content_languages || '').split(',').filter(Boolean)) !== sorted(langs.content || [])) add(product.id, 'languages', 'Product languages differ.');
    if (row.default_experience_id !== (product.config.defaultExperience || '') || row.journey_experience_id !== (product.config.journeyExperience || '')) add(product.id, 'defaults', 'Default or journey experience differs.');
    const appExperiences = product.config.experiences || [];
    const appBooks = [...new Set(appExperiences.flatMap((experience) => experience.bookIds?.length ? experience.bookIds : [experience.bookId].filter(Boolean)))];
    const mediaBooks = links.filter((link) => link.product_id === product.id && link.enabled === 'true').map((link) => link.book_id);
    if (sorted(appBooks) !== sorted(mediaBooks)) add(product.id, 'books', 'Product books differ.');
    for (const experience of appExperiences) for (const book of experience.bookIds?.length ? experience.bookIds : [experience.bookId].filter(Boolean)) {
      const match = experiences.find((entry) => entry.book_id === book && entry.experience_id === experience.id);
      if (!match || match.enabled !== 'true') add(product.id, 'experience_id', `Experience ${book}/${experience.id} differs.`);
      else if (match.template_id !== experience.renderer) add(product.id, 'template_id', `Template for ${book}/${experience.id} differs.`);
    }
    for (const book of mediaBooks) {
      const expected = appExperiences.filter((experience) => (experience.bookIds?.length ? experience.bookIds : [experience.bookId]).includes(book)).map((experience) => experience.id);
      const actual = experiences.filter((entry) => entry.book_id === book && entry.enabled === 'true').sort((left, right) => Number(left.order) - Number(right.order)).map((entry) => entry.experience_id);
      if (expected.join(',') !== actual.join(',')) add(product.id, 'experience_id', `Experience selection or order for ${book} differs.`);
    }
    for (const prefix of ['default', 'journey']) {
      const selected = appExperiences.find((experience) => experience.id === product.config[`${prefix}Experience`]);
      const book = selected?.bookId || selected?.bookIds?.[0] || '';
      if (row[`${prefix}_book_id`] !== book) add(product.id, 'defaults', `${prefix} book differs.`);
    }
  }
  for (const row of mediaProducts.filter((entry) => entry.enabled === 'true')) if (!products.some((product) => product.id === row.product_id && product.config)) add(row.product_id, 'product_id', 'Media product is missing in app configuration.');
  return problems;
}

function stageAStable(value) {
  if (Array.isArray(value)) return value.map(stageAStable);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stageAStable(value[key])]));
}
async function stageAReaderHash(text) {
  if (!globalThis.crypto?.subtle) throw new Error('SHA-256 is unavailable.');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
}
export async function compareStageAExperienceConfigurations({ snapshot, products = [], source, readAppText = null, bookId = null }) {
  const config = snapshot?.catalog?.product_config; if (!config || !source) return [];
  const read = (name) => parseCollectionTable(snapshot.files.get(config[name].path), STAGE_A_REGISTRY_HEADERS[name], config[name].path).rows;
  const links = read('product_books'); const experiences = read('book_experiences'); const diagnostics = [];
  for (const link of links.filter((entry) => entry.enabled === 'true' && (!bookId || entry.book_id === bookId))) {
    const product = products.find((entry) => entry.id === link.product_id && entry.config);
    if (!product) continue;
    for (const entry of experiences.filter((row) => row.book_id === link.book_id && row.enabled === 'true')) {
      const summary = (product.config.experiences || []).find((item) => item.id === entry.experience_id);
      if (!summary || !(summary.bookIds?.length ? summary.bookIds : [summary.bookId]).includes(link.book_id)) continue;
      const detailsPath = `data/experiences/${entry.experience_id}/experience.json`;
      let appText = product.productText?.[detailsPath] || globalThis.__MYGITA_PRODUCT_TEXT__?.[product.id]?.[detailsPath];
      if (!appText && readAppText) try { appText = await readAppText(product, detailsPath); } catch (_) {}
      if (!appText) { diagnostics.push({ product_id: product.id, book_id: link.book_id, experience_id: entry.experience_id, field: 'app_configuration', message: 'App experience configuration is unavailable for parity.' }); continue; }
      try {
        const raw = JSON.parse(appText);
        const manifest = await source.loadBook(link.book_id);
        const reference = snapshot.catalog.books?.find((book) => book.book_id === link.book_id);
        if (!reference?.manifest || !reference.manifest_hash) throw new Error('Book manifest is not declared in the catalog.');
        const manifestText = source.manifestTexts?.get(link.book_id) ?? await source.readText(reference.manifest);
        if (await stageAReaderHash(manifestText) !== reference.manifest_hash || JSON.stringify(stageAStable(JSON.parse(manifestText))) !== JSON.stringify(stageAStable(manifest))) throw new Error('Book manifest hash does not match the catalog.');
        const path = manifest.experiences.find((item) => typeof item === 'object' && item.id === entry.experience_id)?.configuration;
        const declared = manifest.files.find((item) => typeof item === 'object' && item.path === path);
        if (!path || !declared?.hash) throw new Error('Experience configuration is not declared in the book manifest.');
        const text = await source.readText(path);
        if (await stageAReaderHash(text) !== declared.hash) throw new Error('Experience configuration hash does not match its manifest.');
        const actual = validateStageAExperienceShape(JSON.parse(text), path);
        const expected = { id: raw.id, schemaVersion: raw.schemaVersion, verseCollection: raw.verseCollections?.includes(link.book_id) ? link.book_id : raw.verseCollection, languages: raw.languages, bindings: raw.bindings || {}, fallbacks: raw.fallbacks || {}, resources: { ...(raw.resources || {}), ...(raw.collectionResources?.[link.book_id] || {}) }, presentation: Object.fromEntries(['textAlignment', 'panels'].filter((key) => summary[key] !== undefined).map((key) => [key, summary[key]])) };
        for (const field of Object.keys(expected)) {
          let candidate = actual[field] ?? (['bindings', 'fallbacks', 'resources', 'presentation'].includes(field) ? {} : undefined);
          let expectedValue = expected[field];
          if (field === 'presentation') {
            candidate = { ...candidate, ...(candidate.panels ? { panels: normalizePanels(candidate.panels) } : {}) };
            expectedValue = { ...expectedValue, ...(expectedValue.panels ? { panels: normalizePanels(expectedValue.panels) } : {}) };
          }
          if (JSON.stringify(stageAStable(expectedValue)) !== JSON.stringify(stageAStable(candidate))) diagnostics.push({ product_id: product.id, book_id: link.book_id, experience_id: entry.experience_id, field, message: `Experience ${field} differs from app configuration.` });
        }
      } catch (error) { diagnostics.push({ product_id: product.id, book_id: link.book_id, experience_id: entry.experience_id, field: 'configuration', message: error.message }); }
    }
  }
  return diagnostics;
}
