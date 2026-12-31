import { loadCollectionExperienceWithReader, parseCollectionTable } from './player/collection-data.js';
import { isLogicalMediaPath } from './media-contract.js';
import { loadNavigationModel, validateNavigationModel } from './player/navigation-views.js';

const NAVIGATION_HEADERS = Object.freeze({
  'navigation-views': ['view_id', 'order', 'enabled', 'type', 'sequence'],
  'navigation-view-names': ['view_id', 'name'],
  'navigation-groups': ['view_id', 'group_id', 'parent_id', 'chapter'],
  'navigation-group-names': ['view_id', 'group_id', 'name'],
  'navigation-sequence': ['position', 'group_id', 'sid', 'role'],
  sequence: ['position', 'cid', 'snum', 'sid'],
  'source-master': ['cid', 'snum', 'sid', 'shloka_raw', 'shloka', 'word_by_word', 'meaning', 'word_by_word_meaning'],
  'book-chapters': ['cid', 'order'],
  'book-chapter-names': ['cid', 'name']
});

export async function loadExperienceNavigation({ manifest, declaration, dataset, readText }) {
  if (!declaration) return { model: null, error: null };
  try {
    const declared = new Set((manifest.files || []).map((entry) => typeof entry === 'string' ? entry : entry.path));
    const readRows = async (path, contract) => {
      if (!isLogicalMediaPath(path) || !declared.has(path)) throw new Error(`Navigation resource is not declared: ${path}.`);
      return parseCollectionTable(await readText(path), NAVIGATION_HEADERS[contract], path).rows;
    };
    const [canonical, chapters, localized] = await Promise.all([
      readRows(manifest.runtime_view?.verses?.masters?.sa, 'source-master'),
      readRows(manifest.chapters?.structural, 'book-chapters'),
      Promise.all(Object.entries(manifest.chapters?.localized || {}).map(async ([language, path]) => [language, Object.fromEntries((await readRows(path, 'book-chapter-names')).map((row) => [row.cid, row.name]))]))
    ]);
    const chapterNames = Object.fromEntries(localized);
    const model = await loadNavigationModel({ declaration, readRows, canonical, chapters, chapterNames, experienceSids: dataset.rows.map((row) => row.sid) });
    const result = validateNavigationModel(model);
    if (result.errors.length) throw new Error(result.errors.join('; '));
    return { model, error: null };
  } catch (error) { return { model: null, error: error.message }; }
}

export function createMediaResourceReader({ mediaSource, productText }) {
  return async (path) => {
    const source = String(path || '').trim();
    return isLogicalMediaPath(source) ? mediaSource.readText(source) : productText(source);
  };
}

export function createMediaUrlResolver({ mediaSource, resolveProductMediaUrl }) {
  return (value) => {
    const source = String(value || '').trim();
    if (isLogicalMediaPath(source)) return mediaSource.resolveMedia(source);
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(source)) throw new Error(`Owned media must use a logical path: ${source}.`);
    return resolveProductMediaUrl(source);
  };
}

async function settleDatasetMedia(dataset) {
  for (const [cid, value] of dataset.chapterIcons || []) dataset.chapterIcons.set(cid, await value);
  const settleIllustration = async (item) => {
    if (!item) return;
    if (item.resolvedUrl) item.resolvedUrl = await item.resolvedUrl;
    if (item.imageUrl) item.imageUrl = await item.imageUrl;
    if (item.fallback) await settleIllustration(item.fallback);
  };
  for (const row of dataset.rows || []) {
    for (const field of ['primaryAudioUrl', 'chantFullSaUrl', 'chapterIconUrl']) {
      if (row.media?.[field]) row.media[field] = await row.media[field];
    }
    for (const illustration of row.media?.illustrations || []) await settleIllustration(illustration);
    for (const item of row.media?.items || []) await settleIllustration(item);
  }
  return dataset;
}

export async function loadMediaBookExperience(experienceId, {
  bookId,
  mediaSource,
  productText,
  resolveProductMediaUrl = (value) => value,
  collectionId = bookId,
  tableCache = new Map(),
  onCoreReady = null
} = {}) {
  if (!mediaSource?.loadBook || !mediaSource?.readText || !mediaSource?.resolveMedia) {
    throw new Error('Media experience adapter requires a readable media source.');
  }
  if (typeof productText !== 'function') throw new Error('Media experience adapter requires a product configuration reader.');
  const manifest = await mediaSource.loadBook(bookId);
  const supportsExperience = manifest.experiences?.some((entry) =>
    (typeof entry === 'string' ? entry : entry?.id) === experienceId
  );
  if (!supportsExperience) throw new Error(`Book ${bookId} does not declare experience ${experienceId}.`);
  const declaration = manifest.experiences?.find((entry) => entry?.id === experienceId);
  const navigation = declaration?.navigation;
  let mediaConfiguration = null;
  if (declaration?.configuration) {
    const path = declaration.configuration;
    const entry = manifest.files?.find((item) => typeof item === 'object' && item.path === path);
    if (!entry?.hash) throw new Error(`Experience configuration is not declared: ${path}.`);
    const configurationText = await mediaSource.readText(path);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(configurationText));
    const actual = Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
    if (actual !== entry.hash) throw new Error(`Experience configuration hash mismatch: ${path}.`);
    mediaConfiguration = JSON.parse(configurationText);
  }
  const text = createMediaResourceReader({ mediaSource, productText });
  const resolveMediaUrl = createMediaUrlResolver({ mediaSource, resolveProductMediaUrl });
  const source = Object.freeze({ type: 'media-book', bookId, contentVersion: manifest.content_version });
  const runtimeManifest = Object.freeze({
    ...manifest,
    verses: manifest.runtime_view?.verses,
    registries: manifest.runtime_view?.registries
  });
  let navigationPromise = null;
  const dataset = await loadCollectionExperienceWithReader(experienceId, {
    text,
    resolveMediaUrl,
    collectionId,
    manifest: runtimeManifest,
    tableCache,
    mediaConfiguration,
    onCoreReady: typeof onCoreReady === 'function' ? async (coreDataset) => {
      coreDataset.contentSource = source;
      if (navigation) navigationPromise = loadExperienceNavigation({ manifest, declaration: navigation, dataset: coreDataset, readText: (path) => mediaSource.readText(path) });
      await onCoreReady(coreDataset);
    } : null
  });
  dataset.navigation = await (navigationPromise || loadExperienceNavigation({ manifest, declaration: navigation, dataset, readText: (path) => mediaSource.readText(path) }));
  const configuredBooks = [...new Set((dataset.experience?.verseCollections?.length
    ? dataset.experience.verseCollections
    : [dataset.experience?.verseCollection]).filter(Boolean))];
  if (configuredBooks.length > 1) {
    dataset.collections = await Promise.all(configuredBooks.map(async (id, order) => {
      const book = id === manifest.book_id ? manifest : (mediaSource.books?.get(id) || await mediaSource.loadBook(id));
      const languages = [...new Set([...Object.keys(book.runtime_view?.verses?.masters || {}), ...Object.keys(book.name || {})])];
      const localized = Object.fromEntries(languages.map((language) => {
        const name = String(book.name?.[language] || book.name?.en || id);
        return [language, { name, shortName: name, description: '' }];
      }));
      return { id, order: order + 1, localized };
    }));
  }
  dataset.contentSource = source;
  return settleDatasetMedia(dataset);
}
