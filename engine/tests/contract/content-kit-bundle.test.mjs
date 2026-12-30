import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import * as contentKit from '../../js/content-kit.js';
import { CONTENT_KIT_BUNDLE, buildContentKit } from '../../scripts/build-content-kit.mjs';

const engineRoot = path.resolve(import.meta.dirname, '../..');
const mediaRoot = process.env.MYGITA_MEDIA_ROOT || path.resolve(engineRoot, '../../media');
const committed = await readFile(path.join(engineRoot, CONTENT_KIT_BUNDLE), 'utf8');

function loadBundle() {
  const context = { URL, TextEncoder, crypto: webcrypto };
  context.globalThis = context;
  vm.runInNewContext(committed, context);
  return context.MyGitaContentKit;
}

test('the committed content-kit bundle matches its sources', async () => {
  assert.equal(committed, await buildContentKit(), 'content-kit.bundle.js is stale: run pnpm build:content-kit');
});

test('the content-kit bundle exposes exactly the module API and behaves the same', async (t) => {
  const bundle = loadBundle();
  assert.deepEqual(Object.keys(bundle).sort(), Object.keys(contentKit).sort());
  assert.equal(bundle.KIT_VERSION, contentKit.KIT_VERSION);
  assert.match(bundle.KIT_BUILD, /^[a-f0-9]{12}$/);
  assert.equal(new Set(Object.keys(bundle)).size, Object.keys(bundle).length);
  const readText = (logicalPath) => readFile(path.join(mediaRoot, logicalPath), 'utf8');
  const shape = (value) => JSON.parse(JSON.stringify(value));
  assert.deepEqual(shape(bundle.describe().mediaFileSizeLimits), shape(contentKit.describe().mediaFileSizeLimits));
  const portrait = { use: 'acharya-portrait', mimeType: 'image/png', sizeBytes: 150 * 1024 + 1 };
  assert.deepEqual(shape(bundle.checkMediaFileSize(portrait)), shape(contentKit.checkMediaFileSize(portrait)));
  const [moduleMedia, bundleMedia] = await Promise.all([contentKit.openMedia(readText), bundle.openMedia(readText)]);
  const bookId = moduleMedia.books[0]?.id;
  if (!bookId) return t.skip('No book in current Media');
  const [moduleTree, bundleTree] = await Promise.all([contentKit.contentTree(moduleMedia, bookId), bundle.contentTree(bundleMedia, bookId)]);
  assert.deepEqual(shape(bundleTree), shape(moduleTree));
  const file = moduleTree.flatMap((node) => node.files).find((entry) => entry.contract === 'localized-master');
  if (!file) return t.skip('No localized master in the selected book');
  const text = await readText(file.path);
  assert.deepEqual(shape(bundle.readItems(file, text)), shape(contentKit.readItems(file, text)));
  const key = contentKit.readItems(file, text).items[0]?.key;
  if (!key) return t.skip('Selected localized master has no rows');
  assert.equal(bundle.updateItem(file, text, key, { meaning: 'x' }), contentKit.updateItem(file, text, key, { meaning: 'x' }));
});

test('the content-kit bundle is local tooling and never deployed', async () => {
  const deployment = await readFile(path.join(engineRoot, 'scripts/build-deployment.mjs'), 'utf8');
  assert.doesNotMatch(deployment, /content-kit/);
});
