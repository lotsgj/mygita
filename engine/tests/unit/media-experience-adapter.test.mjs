import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaResourceReader, createMediaUrlResolver, loadExperienceNavigation } from '../../js/media-experience-adapter.js';
import { joinChapterRegistry } from '../../js/player/collection-data.js';

test('optional navigation loads declared resources and safely falls back when invalid', async () => {
  const texts = {
    'book/x/views.csv': 'view_id#order#enabled#type#sequence\nchapter#1#true#chapter#book/x/sequence.csv\ntopic#2#true#grouped#book/x/topic.csv\n',
    'book/x/views_en.csv': 'view_id#name\nchapter#Chapter\ntopic#Topic\n',
    'book/x/groups.csv': 'view_id#group_id#parent_id#chapter\ntopic#theme##\n',
    'book/x/groups_en.csv': 'view_id#group_id#name\ntopic#theme#Theme\n',
    'book/x/sequence.csv': 'position#cid#snum#sid\n1#1#1#1.1\n2#1#2#1.2\n',
    'book/x/topic.csv': 'position#group_id#sid#role\n1#theme#1.2#anchor\n2#theme#1.1#power\n',
    'book/x/master.csv': 'cid#snum#sid#shloka_raw#shloka#word_by_word#meaning#word_by_word_meaning\n1#1#1.1#a#a###\n1#2#1.2#b#b###\n',
    'book/x/chapters.csv': 'cid#order\n1#1\n',
    'book/x/chapters_en.csv': 'cid#name\n1#Chapter\n'
  };
  const manifest = { files: Object.keys(texts).map((path) => ({ path })), runtime_view: { verses: { masters: { sa: 'book/x/master.csv' } } }, chapters: { structural: 'book/x/chapters.csv', localized: { en: 'book/x/chapters_en.csv' } } };
  const declaration = { views: 'book/x/views.csv', view_names: { en: 'book/x/views_en.csv' }, groups: 'book/x/groups.csv', group_names: { en: 'book/x/groups_en.csv' } };
  const dataset = { rows: [{ sid: '1.1', cid: '1' }, { sid: '1.2', cid: '1' }] };
  const readText = async (path) => texts[path];
  const result = await loadExperienceNavigation({ manifest, declaration, dataset, readText });
  assert.deepEqual(result.model.sequences['book/x/topic.csv'].map((row) => row.sid), ['1.2', '1.1']);
  assert.equal(result.error, null);
  texts['book/x/topic.csv'] = texts['book/x/topic.csv'].replace('1.2', '9.9');
  const invalid = await loadExperienceNavigation({ manifest, declaration, dataset, readText });
  assert.equal(invalid.model, null);
  assert.ok(invalid.error);
  assert.deepEqual(await loadExperienceNavigation({ manifest, declaration: null, dataset, readText }), { model: null, error: null });
});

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
