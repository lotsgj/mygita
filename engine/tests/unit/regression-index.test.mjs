import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { discoverExperiences } from '../../scripts/regression-index.mjs';
const { resolveMediaRoot } = createRequire(import.meta.url)('../browser/media-root.cjs');

test('browser Media roots normalize CI-style and relative paths', () => {
  const configured = '/home/runner/work/mygita/mygita/../media';
  const root = resolveMediaRoot(configured, '/unused');
  assert.equal(root, '/home/runner/work/mygita/media');
  assert.ok(path.resolve(root, 'catalog.json').startsWith(root + path.sep));
  assert.equal(resolveMediaRoot('../media', '/unused'), path.resolve('../media'));
  assert.equal(resolveMediaRoot('', '/tmp/media/../media'), '/tmp/media');
});

test('discovers each enabled product, experience and declared book', async () => {
  const files = new Map([
    ['products/collection.csv', 'product_id#path#enabled#order\np1#one#true#1\np2#two#false#2\n'],
    ['products/one/data/experiences/collection.csv', 'collection_id#title#catalog_url\ne1#One#data/experiences/e1/catalog.csv\n'],
    ['products/one/data/experiences/e1/catalog.csv', 'content_type#content_url\nconfiguration#data/experiences/e1/experience.json\n'],
    ['products/one/data/experiences/e1/experience.json', JSON.stringify({ id: 'e1', verseCollections: ['book-a', 'book-b'], bindings: { verse: { contentType: 'verse' } } })]
  ]);
  const read = async (name) => { if (!files.has(name)) throw Error(`unexpected ${name}`); return files.get(name); };
  const cases = await discoverExperiences({ read });
  assert.deepEqual(cases.map(({ productId, experience, book }) => [productId, experience, book]), [['p1', 'e1', 'book-a'], ['p1', 'e1', 'book-b']]);
});

test('rejects an experience without a book', async () => {
  const files = new Map([
    ['products/collection.csv', 'product_id#path#enabled#order\np#one#true#1\n'],
    ['products/one/data/experiences/collection.csv', 'collection_id#title#catalog_url\ne#E#data/experiences/e/catalog.csv\n'],
    ['products/one/data/experiences/e/catalog.csv', 'content_type#content_url\nconfiguration#data/experiences/e/experience.json\n'],
    ['products/one/data/experiences/e/experience.json', '{"id":"e"}']
  ]);
  await assert.rejects(discoverExperiences({ read: async (name) => files.get(name) }), /book/);
});

test('coverage merges browser results only for the same clean Media revision', async (t) => {
  const root = path.resolve(import.meta.dirname, '../../..');
  const mediaRoot = path.resolve(process.env.MYGITA_MEDIA_ROOT || path.join(root, '../media'));
  let revision;
  try {
    revision = execFileSync('git', ['-C', mediaRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    if (execFileSync('git', ['-C', mediaRoot, 'status', '--porcelain'], { encoding: 'utf8' }).trim()) return t.skip('Media working tree is dirty');
  } catch { return t.skip('Media revision is unavailable'); }
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mygita-coverage-'));
  try {
    const entry = (await discoverExperiences())[0];
    const result = { product: entry.productId, experience: entry.experience, book: entry.book, scenario: 'Verse UI', status: 'pass', example: 'example' };
    const run = () => execFileSync(process.execPath, ['engine/scripts/verify-media-parity.mjs'], { cwd: root, env: { ...process.env, MYGITA_MEDIA_ROOT: mediaRoot, MYGITA_REGRESSION_REPORT: dir, GITHUB_STEP_SUMMARY: '' }, stdio: 'ignore' });
    await writeFile(path.join(dir, 'browser-coverage.json'), JSON.stringify({ revision, dirty: false, results: [result] }));
    run();
    let report = JSON.parse(await readFile(path.join(dir, 'media-coverage.json'), 'utf8'));
    const matches = (row) => row.scenario === 'Verse UI' && row.product === entry.productId && row.experience === entry.experience && row.book === entry.book;
    assert.ok(report.results.some((row) => matches(row) && row.status === 'pass' && row.example === 'example'));
    await writeFile(path.join(dir, 'browser-coverage.json'), JSON.stringify({ revision: 'stale', dirty: false, results: [result] }));
    run();
    report = JSON.parse(await readFile(path.join(dir, 'media-coverage.json'), 'utf8'));
    assert.ok(report.results.some((row) => matches(row) && row.status === 'not exercised'));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
