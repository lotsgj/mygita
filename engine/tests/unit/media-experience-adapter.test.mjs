import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaResourceReader, createMediaUrlResolver } from '../../js/media-experience-adapter.js';
import { joinChapterRegistry } from '../../js/player/collection-data.js';

test('chapter names join per language, fall back to English and retain registry order', () => {
  const masters = Object.fromEntries(['sa', 'en', 'kn'].map((language) => [language, { rows: [{ cid: '2', sid: '2.1' }, { cid: '1', sid: '1.1' }] }]));
  const chapters = { rows: [{ cid: '1', order: '1' }, { cid: '2', order: '2' }] };
  joinChapterRegistry(masters, chapters, [['en', { rows: [{ cid: '1', name: 'First' }, { cid: '2', name: 'Second' }] }], ['kn', { rows: [{ cid: '1', name: 'ಮೊದಲ' }] }]]);
  assert.equal(masters.sa.rows[0].chapter_name, 'Second');
  assert.equal(masters.kn.rows[1].chapter_name, 'ಮೊದಲ');
  assert.equal(masters.kn.rows[0].chapter_name, 'Second');
  assert.equal(masters.en.rows[1].chapter_order, 1);
  assert.throws(() => joinChapterRegistry({ sa: { rows: [{ cid: '3', sid: '3.1' }] } }, chapters, []), /unknown chapter/);
});

test('experience resources route explicit logical paths without legacy guessing', async () => {
  const calls = [];
  const read = createMediaResourceReader({
    mediaSource: { readText: async (path) => { calls.push(['media', path]); return 'media'; } },
    productText: async (path) => { calls.push(['product', path]); return 'product'; }
  });
  assert.equal(await read('book/bhagavad-gita/verses/master_en.csv'), 'media');
  assert.equal(await read('data/experiences/gita-700/experience.json'), 'product');
  assert.deepEqual(calls, [
    ['media', 'book/bhagavad-gita/verses/master_en.csv'],
    ['product', 'data/experiences/gita-700/experience.json']
  ]);
});

test('owned media resolves only logical paths and rejects absolute legacy URLs', () => {
  const resolve = createMediaUrlResolver({
    mediaSource: { resolveMedia: (path) => `mounted:${path}` },
    resolveProductMediaUrl: (path) => `product:${path}`
  });
  assert.equal(resolve('image/bhagavad-gita/hero.webp'), 'mounted:image/bhagavad-gita/hero.webp');
  assert.equal(resolve('assets/product-icon.svg'), 'product:assets/product-icon.svg');
  assert.throws(() => resolve('https://media.gitajyoti.org/legacy.webp'), /logical path/);
});
