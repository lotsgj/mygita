import test from 'node:test';
import assert from 'node:assert/strict';
import { validateNavigationModel as validateNavigationViews, readNavigationModel as readNavigationView, navigationModelCoverage as navigationCoverage, selectNavigationState, stepNavigationSid } from '../../js/player/navigation-views.js';
import { describe, checkFile, listNavigationViews, readNavigationView as readKitView, validateNavigationViews as validateKitViews, navigationCoverage as kitCoverage, planNavigationVerseMutation, planNavigationGroupMutation, planNavigationViewMutation, mutationSnapshot } from '../../js/content-kit.js';
import { createHash } from 'node:crypto';

const fixture = () => ({
  views: [{ view_id: 'chapters', order: '1', enabled: 'true', type: 'chapter', sequence: 'chapter.csv' }, { view_id: 'tattvamasi', order: '2', enabled: 'true', type: 'grouped', sequence: 'topic.csv' }],
  viewNames: { en: [{ view_id: 'chapters', name: 'By chapter' }, { view_id: 'tattvamasi', name: 'Tattvamasi' }] },
  groups: [{ view_id: 'tattvamasi', group_id: 'part', parent_id: '', chapter: '' }, { view_id: 'tattvamasi', group_id: 'topic', parent_id: 'part', chapter: '' }, { view_id: 'tattvamasi', group_id: 'prayer', parent_id: '', chapter: 'A' }],
  groupNames: { en: [{ view_id: 'tattvamasi', group_id: 'part', name: 'Part' }, { view_id: 'tattvamasi', group_id: 'topic', name: 'Topic' }] },
  sequences: { 'chapter.csv': [{ position: '1', cid: 'A', snum: '1', sid: 'A.1' }, { position: '2', cid: '1', snum: '1', sid: '1.1' }, { position: '3', cid: '2', snum: '7', sid: '2.7' }], 'topic.csv': [{ position: '1', group_id: 'prayer', sid: 'A.1', role: '' }, { position: '2', group_id: 'topic', sid: '2.7', role: 'anchor' }, { position: '3', group_id: 'topic', sid: '1.1', role: 'power' }] },
  canonical: [{ sid: 'A.1', cid: 'A' }, { sid: '1.1', cid: '1' }, { sid: '2.7', cid: '2' }], chapters: [{ cid: 'A' }, { cid: '1' }, { cid: '2' }], chapterNames: { en: { A: 'Prayers', 1: 'One', 2: 'Two' } }
});

test('navigation CSV contracts expose the agreed headers and validate fields', () => {
  const contracts = describe().contracts;
  assert.deepEqual(contracts['navigation-views'].headers, ['view_id', 'order', 'enabled', 'type', 'sequence']);
  assert.deepEqual(contracts['navigation-group-names'].headers, ['view_id', 'group_id', 'name']);
  assert.deepEqual(contracts['navigation-sequence'].headers, ['position', 'group_id', 'sid', 'role']);
  const file = { path: 'book/test/navigation/views.csv', contract: 'navigation-views' };
  const good = 'view_id#order#enabled#type#sequence\nchapter#1#true#chapter#book/test/sequence.csv\n';
  assert.deepEqual(checkFile(file, good), []);
  assert.ok(checkFile(file, good.replace('#true#', '#maybe#')).length);
});

test('Kit reads declared and inventoried navigation resources and provides localized views', async () => {
  const files = {
    'book/test/source.csv': ['source-master', 'cid#snum#sid#shloka_raw#shloka#word_by_word#meaning#word_by_word_meaning\nA#1#A.1#a#a###\n1#1#1.1#b#b###\n'],
    'book/test/chapters.csv': ['book-chapters', 'cid#order\nA#1\n1#2\n'],
    'book/test/chapters_en.csv': ['book-chapter-names', 'cid#name\nA#Prayers\n1#One\n'],
    'book/test/sequence.csv': ['sequence', 'position#cid#snum#sid\n1#A#1#A.1\n2#1#1#1.1\n'],
    'book/test/views.csv': ['navigation-views', 'view_id#order#enabled#type#sequence\nchapter#1#true#chapter#book/test/sequence.csv\ntopic#2#true#grouped#book/test/topic.csv\n'],
    'book/test/view_names_en.csv': ['navigation-view-names', 'view_id#name\nchapter#Chapter\ntopic#Topic\n'],
    'book/test/groups.csv': ['navigation-groups', 'view_id#group_id#parent_id#chapter\ntopic#p##A\ntopic#t##\n'],
    'book/test/group_names_en.csv': ['navigation-group-names', 'view_id#group_id#name\ntopic#t#Theme\n'],
    'book/test/topic.csv': ['navigation-sequence', 'position#group_id#sid#role\n1#t#1.1#anchor\n2#p#A.1#\n']
  };
  const navigation = { views: 'book/test/views.csv', view_names: { en: 'book/test/view_names_en.csv' }, groups: 'book/test/groups.csv', group_names: { en: 'book/test/group_names_en.csv' } };
  const manifest = { files: Object.keys(files).map((path) => ({ path })), runtime_view: { verses: { masters: { sa: 'book/test/source.csv' } } }, chapters: { structural: 'book/test/chapters.csv', localized: { en: 'book/test/chapters_en.csv' } }, experiences: [{ id: 'sara', files: ['book/test/sequence.csv'], navigation }] };
  const media = { books: [{ id: 'test', manifest }], fileIndex: new Map(Object.entries(files).map(([path, [contract]]) => [path, { path, contract }])), readText: async (path) => path === 'book/test/manifest.json' ? JSON.stringify(manifest) : files[path][1] };
  assert.deepEqual((await listNavigationViews(media, 'test', 'sara', 'kn')).map((view) => view.name), ['Chapter', 'Topic']);
  assert.deepEqual((await readKitView(media, 'test', 'sara', 'topic')).sids, ['1.1', 'A.1']);
  assert.deepEqual((await validateKitViews(media, 'test', 'sara')).errors, []);
  assert.deepEqual((await kitCoverage(media, 'test', 'sara', 'topic')).missing_sids, []);
  media.catalogFile = { path: 'catalog.json' }; media.catalog = { mounts: [{ mount_id: 'test' }] }; media.inventoryParts = [{ path: 'files.json' }]; media.books[0].manifestPath = 'book/test/manifest.json';
  const hashText = async (text) => createHash('sha256').update(text).digest('hex');
  const move = await planNavigationVerseMutation(media, { book_id: 'test', experience_id: 'sara', view_id: 'topic', operation: 'move', sid: 'A.1', position: 1 }, { hashText });
  const edited = mutationSnapshot(media, move);
  assert.deepEqual((await readKitView(edited, 'test', 'sara', 'topic')).sids, ['A.1', '1.1']);
  assert.deepEqual(move.validation.errors, []);
  const removed = await planNavigationVerseMutation(media, { book_id: 'test', experience_id: 'sara', view_id: 'topic', operation: 'remove', sid: '1.1' }, { hashText });
  const restored = await planNavigationVerseMutation(mutationSnapshot(media, removed), { book_id: 'test', experience_id: 'sara', view_id: 'topic', operation: 'add', sid: '1.1', group_id: 't', role: 'power', position: 1 }, { hashText });
  assert.deepEqual((await readKitView(mutationSnapshot(mutationSnapshot(media, removed), restored), 'test', 'sara', 'topic')).sids, ['1.1', 'A.1']);
  const groupMove = await planNavigationGroupMutation(media, { book_id: 'test', experience_id: 'sara', view_id: 'topic', group_id: 'p', operation: 'move', before_group_id: 't' }, { hashText });
  assert.deepEqual((await readKitView(mutationSnapshot(media, groupMove), 'test', 'sara', 'topic')).sids, ['A.1', '1.1']);
  await assert.rejects(() => planNavigationGroupMutation(media, { book_id: 'test', experience_id: 'sara', view_id: 'topic', group_id: 'p', operation: 'remove' }, { hashText }), /not empty/);
  await assert.rejects(() => planNavigationViewMutation(media, { book_id: 'test', experience_id: 'sara', view_id: 'chapter', operation: 'change', values: { enabled: 'false' } }, { hashText }).then((plan) => planNavigationViewMutation(mutationSnapshot(media, plan), { book_id: 'test', experience_id: 'sara', view_id: 'topic', operation: 'change', values: { enabled: 'false' } }, { hashText })), /last enabled/);
  const draft = await planNavigationViewMutation(media, { book_id: 'test', experience_id: 'sara', view_id: 'new', operation: 'add', values: { sequence: 'book/test/new.csv' }, names: { en: 'New view' } }, { hashText });
  assert.ok(draft.validation.errors.some((error) => error.includes('Empty view sequence')));
  assert.ok((await validateKitViews(mutationSnapshot(media, draft), 'test', 'sara')).errors.length);
  const reordered = await planNavigationViewMutation(media, { book_id: 'test', experience_id: 'sara', view_id: 'topic', operation: 'move', position: 1 }, { hashText });
  assert.deepEqual((await listNavigationViews(mutationSnapshot(media, reordered), 'test', 'sara')).map((view) => view.view_id), ['topic', 'chapter']);
  media.fileIndex.delete('book/test/topic.csv');
  await assert.rejects(() => listNavigationViews(media, 'test', 'sara'), /inventoried/);
});

test('navigation views validate hierarchical grouping and preserve shared SID content', () => {
  const input = fixture(); const report = validateNavigationViews(input);
  assert.deepEqual(report.errors, []);
  const view = readNavigationView(input, 'tattvamasi', 'kn');
  assert.deepEqual(view.sids, ['A.1', '2.7', '1.1']);
  assert.equal(view.groups[0].name, 'Prayers');
  assert.equal(view.groups[1].children[0].name, 'Topic');
  assert.deepEqual(navigationCoverage(input, 'tattvamasi').missing_sids, []);
  input.sequences['topic.csv'].pop();
  assert.deepEqual(navigationCoverage(input, 'tattvamasi').missing_sids, ['1.1']);
  assert.deepEqual(validateNavigationViews(input).warnings.find((warning) => warning.code === 'omitted_sids').sids, ['1.1']);
});

test('a view may only reference SIDs in its experience sequence', () => {
  const input = fixture();
  input.experienceSids = ['A.1', '1.1'];
  assert.ok(validateNavigationViews(input).errors.some((error) => error.includes('2.7')));
});

test('navigation names and chapter view are unambiguous', () => {
  const duplicate = fixture();
  duplicate.viewNames.en.push({ ...duplicate.viewNames.en[0] });
  assert.ok(validateNavigationViews(duplicate).errors.some((error) => error.includes('view name')));
  const reordered = fixture();
  [reordered.sequences['chapter.csv'][0].sid, reordered.sequences['chapter.csv'][1].sid] = [reordered.sequences['chapter.csv'][1].sid, reordered.sequences['chapter.csv'][0].sid];
  assert.ok(validateNavigationViews(reordered).errors.some((error) => error.includes('chapter sequence')));
});

test('view selection preserves SID on switches and finds enabled views for direct links', () => {
  const model = fixture();
  model.sequences['topic.csv'].pop();
  assert.deepEqual(selectNavigationState(model, { viewId: 'tattvamasi', sid: '2.7', mode: 'switch' }), { viewId: 'tattvamasi', sid: '2.7' });
  assert.deepEqual(selectNavigationState(model, { viewId: 'tattvamasi', sid: '1.1', mode: 'switch' }), { viewId: 'tattvamasi', sid: 'A.1' });
  assert.deepEqual(selectNavigationState(model, { viewId: 'tattvamasi', sid: '1.1', mode: 'link' }), { viewId: 'chapters', sid: '1.1' });
  assert.equal(selectNavigationState(model, { sid: '9.9', mode: 'link' }), null);
  model.views[1].enabled = 'false';
  assert.deepEqual(selectNavigationState(model, { viewId: 'tattvamasi', sid: '2.7' }), { viewId: 'chapters', sid: '2.7' });
});

test('next and previous traverse active view order without changing canonical rows', () => {
  const model = fixture();
  assert.equal(stepNavigationSid(model, 'tattvamasi', 'A.1', 1), '2.7');
  assert.equal(stepNavigationSid(model, 'tattvamasi', '1.1', -1), '2.7');
  assert.equal(stepNavigationSid(model, 'tattvamasi', '1.1', 1), null);
  assert.equal(stepNavigationSid(model, 'missing', 'A.1', 1), null);
});

test('navigation validation rejects invalid trees, ordering, assignments and missing names', () => {
  const cases = [
    (x) => { x.views[1].order = '1'; }, (x) => { x.views.forEach((v) => { v.enabled = 'false'; }); },
    (x) => { x.sequences['topic.csv'][1].position = '4'; }, (x) => { x.sequences['topic.csv'][2].sid = '2.7'; },
    (x) => { x.sequences['topic.csv'][2].sid = '9.9'; }, (x) => { x.sequences['topic.csv'][2].group_id = 'missing'; },
    (x) => { x.groups[0].parent_id = 'topic'; }, (x) => { x.groups[1].parent_id = 'missing'; },
    (x) => { x.sequences['topic.csv'][1].group_id = 'part'; }, (x) => { x.groups.push({ view_id: 'tattvamasi', group_id: 'empty', parent_id: '', chapter: '' }); },
    (x) => { x.sequences['topic.csv'][2].group_id = 'prayer'; }, (x) => { x.groupNames.en.pop(); },
    (x) => { x.sequences['topic.csv'][1].role = 'other'; }
  ];
  for (const mutate of cases) { const input = fixture(); mutate(input); assert.ok(validateNavigationViews(input).errors.length, mutate.toString()); }
});
