import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCollectionTable } from '../js/player/collection-data.js';
import { loadMediaBookExperience } from '../js/media-experience-adapter.js';
import { safeMediaPath, validateBookManifest, validateMediaCatalog } from '../js/media-source.js';

const repoRoot = resolve(import.meta.dirname, '../..');
const table = (text, headers, label) => parseCollectionTable(text, headers, label).rows;

// Keep registry discovery in one place; the registry can move to Media later.
export async function discoverExperiences({ read = (name) => readFile(resolve(repoRoot, name), 'utf8') } = {}) {
  const products = table(await read('products/collection.csv'), ['product_id', 'path', 'enabled', 'order'], 'products');
  const cases = [];
  for (const product of products.filter((p) => p.enabled === 'true')) {
    if (!/^[\w-]+$/.test(product.path)) throw Error(`Invalid product path ${product.path}`);
    const prefix = `products/${product.path}/`;
    const experiences = table(await read(`${prefix}data/experiences/collection.csv`), ['collection_id', 'title', 'catalog_url'], 'experiences');
    for (const experience of experiences) {
      const catalog = table(await read(prefix + experience.catalog_url), ['content_type', 'content_url'], experience.catalog_url);
      const configPath = catalog.find((row) => row.content_type === 'configuration')?.content_url;
      if (!configPath) throw Error(`${experience.collection_id} has no configuration`);
      const config = JSON.parse(await read(prefix + configPath));
      if (config.id !== experience.collection_id) throw Error(`Experience id mismatch: ${experience.collection_id}`);
      const books = config.verseCollections || (config.verseCollection ? [config.verseCollection] : []);
      if (!books.length) throw Error(`${config.id} has no book`);
      for (const book of books) cases.push({ productId: product.product_id, product: product.path, experience: config.id, book, config });
    }
  }
  if (!cases.length) throw Error('No enabled product experiences found');
  return cases;
}

export class RegressionMediaSource {
  constructor(root) { this.root = root; this.catalog = null; this.books = new Map(); }
  async readText(path) { return readFile(resolve(this.root, safeMediaPath(path)), 'utf8'); }
  async loadCatalog() {
    if (!this.catalog) this.catalog = validateMediaCatalog(JSON.parse(await readFile(resolve(this.root, 'catalog.json'), 'utf8')), { catalogRoot: 'https://media.gitajyoti.org/' });
    return this.catalog;
  }
  async loadBook(bookId) {
    if (this.books.has(bookId)) return this.books.get(bookId);
    const entry = (await this.loadCatalog()).books.find((book) => book.book_id === bookId);
    if (!entry) throw new Error(`Media catalog does not contain book ${bookId}.`);
    const manifest = validateBookManifest(JSON.parse(await this.readText(entry.manifest)), bookId);
    this.books.set(bookId, manifest);
    return manifest;
  }
  resolveMedia(path) { return pathToFileURL(resolve(this.root, safeMediaPath(path))).href; }
}

export async function loadExperienceCase(entry, mediaSource, requests = []) {
  return loadMediaBookExperience(entry.experience, {
    bookId: entry.book, mediaSource,
    productText: (name) => { requests.push(name); return readFile(resolve(repoRoot, 'products', entry.product, name), 'utf8'); },
    resolveProductMediaUrl: (value) => value, collectionId: entry.book
  });
}
