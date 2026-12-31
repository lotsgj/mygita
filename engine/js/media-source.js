import { validateStageARegistries } from './stage-a-registry.js';
import { manifestFileHash, normalizeMediaCatalog, resolveRemoteMediaUrl, safeMediaPath, selectMediaMount, validateBookManifest } from './media-contract.js';
import { CONTENT_KIT_V4_VERSION } from './content-kit-v4-version.js';

export { safeMediaPath, validateBookManifest } from './media-contract.js';
export function validateMediaCatalog(catalog, options) { return normalizeMediaCatalog(catalog, options); }

function normalizeRootUrl(rootUrl) {
  const url = new URL(String(rootUrl || ''));
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Remote media root must use HTTP or HTTPS.');
  return url.href.endsWith('/') ? url.href : `${url.href}/`;
}
function parseJson(text, path) {
  try { return JSON.parse(text); } catch (error) { throw new Error(`Media file ${path} is not valid JSON (${error.message}; received ${JSON.stringify(String(text).slice(0, 80))}).`); }
}

// Bypass the service worker's offline catalog fallback when deciding whether a
// previously required update may be cleared. A cached catalog is not proof.
export async function verifyFreshCompatibleCatalog({ rootUrl, catalogPath = 'catalog.json', fetchImpl = globalThis.fetch?.bind(globalThis) } = {}) {
  const url = new URL(catalogPath, normalizeRootUrl(rootUrl));
  url.searchParams.set('mgfresh', '1');
  url.searchParams.set('check', String(Date.now()));
  const response = await fetchImpl(url.href, { cache: 'no-store' });
  if (!response?.ok) throw new Error('Unable to check the current media catalog.');
  normalizeMediaCatalog(await response.json(), { catalogRoot: normalizeRootUrl(rootUrl) });
  return true;
}

async function stageProductConfigurationSnapshot(catalog, readText, validate) {
    if (!catalog.product_config) return null;
    if (typeof validate !== 'function') throw Object.assign(new Error('Product configuration validation is unavailable.'), { code: 'PRODUCT_CONFIG_VALIDATION_UNAVAILABLE' });
    const references = [];
    const visit = (value) => {
      if (!value || typeof value !== 'object') return;
      if (Object.hasOwn(value, 'path') || Object.hasOwn(value, 'hash')) { references.push(value); return; }
      for (const nested of Object.values(value)) visit(nested);
    };
    visit(catalog.product_config);
    const loaded = await Promise.all(references.map(async (reference) => {
      const path = safeMediaPath(reference.path);
      if (!/^[a-f0-9]{64}$/.test(String(reference.hash || ''))) throw new Error(`Invalid product configuration hash for ${path}.`);
      const text = await readText(path, reference.hash);
      if (!globalThis.crypto?.subtle) throw new Error('SHA-256 is unavailable for product configuration.');
      const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      const hash = Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, '0')).join('');
      if (hash !== reference.hash) throw Object.assign(new Error(`Product configuration hash mismatch for ${path}.`), { code: 'hash_mismatch', path });
      return [path, text];
    }));
    const files = new Map();
    for (const [path, text] of loaded) {
      if (files.has(path) && files.get(path) !== text) throw new Error(`Conflicting product configuration references for ${path}.`);
      files.set(path, text);
    }
    const report = await validate({ catalog, files });
    if (!report || !Array.isArray(report.blocking) || report.blocking.length) throw Object.assign(new Error('Product configuration is invalid.'), { code: 'invalid_configuration', problems: report?.blocking || [] });
    return Object.freeze({ catalog, files });
  }

export async function verifyStageAProductSnapshot({ catalog, files }) {
  if (!catalog?.product_config || !(files instanceof Map)) throw new Error('Invalid cached product configuration.');
  return stageProductConfigurationSnapshot(catalog, async (path) => {
    if (!files.has(path)) throw new Error(`Cached product configuration is missing ${path}.`);
    return files.get(path);
  }, validateStageARegistries);
}

export class RemoteMediaSource {
  constructor({ rootUrl, catalogPath = 'catalog.json', fetchImpl = globalThis.fetch?.bind(globalThis), validateProductConfiguration = validateStageARegistries } = {}) {
    if (typeof fetchImpl !== 'function') throw new Error('Remote media source requires fetch.');
    this.rootUrl = normalizeRootUrl(rootUrl);
    this.catalogPath = String(catalogPath || 'catalog.json').trim();
    this.fetchImpl = fetchImpl;
    this.catalog = null;
    this.books = new Map();
    this.manifestTexts = new Map();
    this.fileHashes = new Map();
    this.pendingUpdate = null;
    this.productConfiguration = null;
    this.productConfigurationDiagnostic = null;
    this.validateProductConfiguration = validateProductConfiguration;
  }
  get label() { return this.rootUrl; }
  get needsRefresh() { return false; }
  restoreProductConfiguration(snapshot) {
    if (this.catalog) return false;
    this.catalog = normalizeMediaCatalog(snapshot.catalog, { catalogRoot: this.rootUrl });
    this.productConfiguration = snapshot;
    return true;
  }
  catalogUrl() {
    const url = new URL(this.catalogPath, this.rootUrl);
    url.searchParams.set('mgc', '1');
    url.searchParams.set('kit', CONTENT_KIT_V4_VERSION);
    url.searchParams.set('check', String(Date.now()));
    return url.href;
  }
  resolve(path) {
    if (!this.catalog) throw new Error('Load the media catalog before resolving media.');
    const logical = safeMediaPath(path);
    const hash = this.fileHashes.get(logical);
    if (!hash) throw new Error(`Media file ${logical} is not declared by a loaded book manifest.`);
    return resolveRemoteMediaUrl(this.catalog, logical, hash);
  }
  resolveMedia(path) { return this.resolve(path); }
  async fetchText(url, path, options = {}) {
    const response = await this.fetchImpl(url, options);
    if (!response?.ok) throw new Error(`Unable to load media file ${path} (${response?.status || 'network error'}).`);
    return response.text();
  }
  async readText(path) {
    const logical = safeMediaPath(path);
    return this.fetchText(this.resolve(logical), logical, { cache: 'default' });
  }
  async readJson(path) { return parseJson(await this.readText(path), path); }
  async loadCatalog({ refresh = false } = {}) {
    if (this.catalog && !refresh) return this.catalog;
    const previousVersion = this.catalog?.content_version;
    const raw = parseJson(await this.fetchText(this.catalogUrl(), this.catalogPath, { cache: 'no-store' }), this.catalogPath);
    this.catalog = normalizeMediaCatalog(raw, { catalogRoot: this.rootUrl });
    if (refresh || (previousVersion && previousVersion !== this.catalog.content_version)) { this.books.clear(); this.manifestTexts.clear(); this.fileHashes.clear(); }
    return this.catalog;
  }
  async loadBook(bookId, { refresh = false } = {}) {
    const id = String(bookId || '').trim();
    const catalog = await this.loadCatalog({ refresh });
    if (!refresh && this.books.has(id)) return this.books.get(id);
    const entry = catalog.books.find((book) => book.book_id === id);
    if (!entry) throw new Error(`Media catalog does not contain book ${id}.`);
    const manifestUrl = resolveRemoteMediaUrl(this.catalog, entry.manifest, entry.manifest_hash);
    const manifestText = await this.fetchText(manifestUrl, entry.manifest, { cache: 'default' });
    const manifest = validateBookManifest(parseJson(manifestText, entry.manifest), id);
    this.manifestTexts.set(id, manifestText);
    this.fileHashes.set(entry.manifest, entry.manifest_hash);
    for (const file of manifest.files) {
      const existing = this.fileHashes.get(file.path);
      if (existing && existing !== file.hash) throw new Error(`Loaded book manifests disagree about ${file.path}.`);
      this.fileHashes.set(file.path, file.hash);
    }
    this.books.set(id, manifest);
    return manifest;
  }
  async stageProductConfiguration(catalog) {
    return stageProductConfigurationSnapshot(catalog, (path, hash) => this.fetchText(resolveRemoteMediaUrl(catalog, path, hash), path, { cache: 'default' }), this.validateProductConfiguration);
  }
  async checkForUpdates(bookIds = [...this.books.keys()]) {
    if (!this.catalog) return { changed: false, books: [] };
    this.pendingUpdate = null;
    const fresh = normalizeMediaCatalog(parseJson(await this.fetchText(this.catalogUrl(), this.catalogPath, { cache: 'no-store' }), this.catalogPath), { catalogRoot: this.rootUrl });
    const changedIds = [...new Set([...fresh.books, ...this.catalog.books].map((entry) => entry.book_id))].filter((id) => fresh.books.find((entry) => entry.book_id === id)?.manifest_hash !== this.catalog.books.find((entry) => entry.book_id === id)?.manifest_hash);
    const productConfigurationChanged = JSON.stringify(fresh.product_config || null) !== JSON.stringify(this.catalog.product_config || null);
    if (!changedIds.length && !productConfigurationChanged) return { changed: false, books: [] };
    let productConfiguration = this.productConfiguration; let diagnostic = null;
    if (productConfigurationChanged) {
      try { productConfiguration = await this.stageProductConfiguration(fresh); }
      catch (error) { diagnostic = { code: error.code || 'invalid_configuration', message: error.message, path: error.path || null }; }
    }
    this.productConfigurationDiagnostic = diagnostic;
    if (diagnostic && !changedIds.length) return { changed: false, books: [], diagnostics: [diagnostic] };
    const pendingBooks = new Map();
    for (const id of changedIds.filter((id) => bookIds.includes(id))) {
      const entry = fresh.books.find((candidate) => candidate.book_id === id);
      if (!entry) continue;
      const manifestUrl = resolveRemoteMediaUrl(fresh, entry.manifest, entry.manifest_hash);
      const manifestText = await this.fetchText(manifestUrl, entry.manifest, { cache: 'default' });
      const manifest = validateBookManifest(parseJson(manifestText, entry.manifest), id);
      const old = this.books.get(id); const oldHashes = new Map((old?.files || []).map((file) => [file.path, file.hash]));
      for (const file of manifest.files.filter((candidate) => /\.(?:csv|json)$/i.test(candidate.path) && oldHashes.get(candidate.path) !== candidate.hash)) {
        const response = await this.fetchImpl(resolveRemoteMediaUrl(fresh, file.path, file.hash), { cache: 'default', credentials: 'omit', mode: 'cors' });
        if (!response?.ok) throw new Error(`Unable to prefetch changed media file ${file.path} (${response?.status || 'network error'}).`);
      }
      pendingBooks.set(id, { manifest, manifestText, manifestHash: entry.manifest_hash });
    }
    const stagedCatalog = diagnostic ? { ...fresh, product_config: this.catalog.product_config } : fresh;
    if (productConfiguration) productConfiguration = { ...productConfiguration, catalog: stagedCatalog };
    this.pendingUpdate = { catalog: stagedCatalog, books: pendingBooks, changedIds, productConfiguration };
    if (diagnostic) return { changed: true, books: changedIds, diagnostics: [diagnostic] };
    return productConfigurationChanged ? { changed: true, books: changedIds, productConfigurationChanged: true } : { changed: true, books: changedIds };
  }
  applyPendingUpdate() {
    if (!this.pendingUpdate) return false;
    this.catalog = this.pendingUpdate.catalog;
    this.productConfiguration = this.pendingUpdate.productConfiguration;
    for (const id of this.pendingUpdate.changedIds || []) { this.books.delete(id); this.manifestTexts.delete(id); }
    for (const [id, entry] of this.pendingUpdate.books) { this.books.set(id, entry.manifest); this.manifestTexts.set(id, entry.manifestText); }
    this.fileHashes.clear();
    for (const [id, manifest] of this.books) {
      const catalogEntry = this.catalog.books.find((entry) => entry.book_id === id);
      if (catalogEntry) this.fileHashes.set(catalogEntry.manifest, catalogEntry.manifest_hash);
      for (const file of manifest.files) this.fileHashes.set(file.path, file.hash);
    }
    this.pendingUpdate = null;
    return true;
  }
}

function selectedMediaFiles(fileList) {
  const selected = Array.from(fileList || []);
  const files = new Map();
  const catalogFile = selected.find((file) => /(^|\/)catalog\.json$/.test(String(file.webkitRelativePath || file.name).replace(/\\/g, '/')));
  const catalogOriginal = String(catalogFile?.webkitRelativePath || catalogFile?.name || '').replace(/\\/g, '/');
  const rootPrefix = catalogOriginal.slice(0, Math.max(0, catalogOriginal.length - 'catalog.json'.length));
  for (const file of selected) {
    const original = String(file.webkitRelativePath || file.name).replace(/\\/g, '/');
    const path = rootPrefix && original.startsWith(rootPrefix) ? original.slice(rootPrefix.length) : original;
    files.set(path, file);
  }
  return { files, rootName: rootPrefix.replace(/\/$/, '').split('/').at(-1) || 'media' };
}

class LocalMediaSource {
  constructor({ catalogPath = 'catalog.json', createObjectUrl = (file) => URL.createObjectURL(file), revokeObjectUrl = (url) => URL.revokeObjectURL(url) } = {}) {
    this.catalogPath = String(catalogPath || 'catalog.json').trim();
    this.createObjectUrl = createObjectUrl;
    this.revokeObjectUrl = revokeObjectUrl;
    this.objectUrls = new Map();
    this.catalog = null;
    this.books = new Map();
    this.manifestTexts = new Map();
  }
  get needsRefresh() { return false; }
  assertLocalMount(path) {
    if (!this.catalog) return;
    const mount = selectMediaMount(this.catalog, path);
    if (mount.local !== this.rootName) throw new Error(`Media path ${path} requires local folder "${mount.local}"; selected "${this.rootName}".`);
  }
  async readText(path) { return (await this.readFile(path)).text(); }
  async readJson(path) { return parseJson(await this.readText(path), path); }
  async stageProductConfiguration(catalog) { return stageProductConfigurationSnapshot(catalog, (path) => this.readText(path), validateStageARegistries); }
  async loadCatalog({ refresh = false } = {}) {
    if (!refresh && this.catalog) return this.catalog;
    const raw = parseJson(await (await this.readCatalogFile()).text(), this.catalogPath);
    this.catalog = normalizeMediaCatalog(raw, { catalogRoot: 'https://schema1.invalid/' });
    if (refresh) { this.books.clear(); this.manifestTexts.clear(); }
    return this.catalog;
  }
  async loadBook(bookId, { refresh = false } = {}) {
    const id = String(bookId || '').trim();
    if (!refresh && this.books.has(id)) return this.books.get(id);
    const entry = (await this.loadCatalog({ refresh })).books.find((book) => book.book_id === id);
    if (!entry) throw new Error(`Media catalog does not contain book ${id}.`);
    const text = await this.readText(entry.manifest);
    const manifest = validateBookManifest(parseJson(text, entry.manifest), id);
    this.manifestTexts.set(id, text);
    this.books.set(id, manifest);
    return manifest;
  }
  async resolveMedia(path) {
    const logical = safeMediaPath(path);
    if (!this.objectUrls.has(logical)) this.objectUrls.set(logical, this.createObjectUrl(await this.readFile(logical)));
    return this.objectUrls.get(logical);
  }
  release() {
    this.objectUrls.forEach((url) => this.revokeObjectUrl(url));
    this.objectUrls.clear();
  }
}

export class FilesMediaSource extends LocalMediaSource {
  constructor({ fileList, ...options } = {}) {
    super(options);
    const selected = selectedMediaFiles(fileList);
    this.files = selected.files;
    this.rootName = selected.rootName;
    if (!this.files.has(this.catalogPath)) throw new Error('The selected folder is missing catalog.json.');
  }
  get label() { return this.rootName; }
  async readCatalogFile() { return this.files.get(this.catalogPath); }
  async readFile(path) {
    const logical = safeMediaPath(path);
    this.assertLocalMount(logical);
    const file = this.files.get(logical);
    if (!file) throw new Error(`The selected media folder is missing ${logical}.`);
    return file;
  }
}

async function directoryFile(root, path) {
  const parts = String(path).split('/');
  let directory = root;
  for (const part of parts.slice(0, -1)) directory = await directory.getDirectoryHandle(part);
  const handle = await directory.getFileHandle(parts.at(-1));
  return handle.getFile();
}

export class DirectoryMediaSource extends LocalMediaSource {
  constructor({ directoryHandle, ...options } = {}) {
    if (!directoryHandle || directoryHandle.kind !== 'directory') throw new Error('Local media source requires a directory handle.');
    super(options);
    this.directoryHandle = directoryHandle;
    this.rootName = directoryHandle.name || 'media';
  }
  get label() { return this.rootName; }
  async readCatalogFile() { return directoryFile(this.directoryHandle, this.catalogPath); }
  async readFile(path) {
    const logical = safeMediaPath(path);
    this.assertLocalMount(logical);
    try { return await directoryFile(this.directoryHandle, logical); }
    catch { throw new Error(`The selected media folder is missing ${logical}.`); }
  }
}
