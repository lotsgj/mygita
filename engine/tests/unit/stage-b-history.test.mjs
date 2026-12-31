import test from 'node:test';
import assert from 'node:assert/strict';
import { compareResumeTimes, legacyExperienceLocation, chooseContinue, nextResumeTimestamp, engagementPrefix, engagementKey, historyRowIsOrphan } from '../../js/stage-b-history.js';

test('resume timestamps put invalid values first and B wins ties', () => {
  assert.equal(compareResumeTimes('', '2026-01-01T00:00:00.000Z'), 1);
  assert.equal(compareResumeTimes('bad', null), 1);
  assert.equal(compareResumeTimes('2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'), 1);
  assert.equal(compareResumeTimes('2026-01-02T00:00:00.000Z', '2026-01-01T00:00:00.000Z'), -1);
});

test('legacy Continue uses the experience rather than the selected product', () => {
  assert.deepEqual(legacyExperienceLocation('gita-yoga'), { product: 'bhagavad-gita', book: 'bhagavad-gita' });
  assert.deepEqual(legacyExperienceLocation('sukta-chant'), { product: 'sukta', book: null });
  assert.equal(legacyExperienceLocation('unknown'), null);
  const result = chooseContinue({lastExperience:{experience:'gita-yoga',sid:'2.47',savedAt:'2026-01-02T00:00:00Z'}, s25b:{last:{product:'sukta',book:'purusha-sukta',experience:'sukta-chant',sid:'1.1',savedAt:'2026-01-01T00:00:00Z'}}});
  assert.equal(result.experience, 'gita-yoga');
  assert.equal(result.book, 'bhagavad-gita');
});

test('new timestamp advances past a future legacy timestamp', () => {
  assert.equal(nextResumeTimestamp('2026-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z'), '2027-01-01T00:00:00.001Z');
});

test('engagement keys isolate profile identity and encode delimiters', () => {
  assert.equal(engagementPrefix(1), 's25b:eng:n~1:');
  assert.equal(engagementPrefix('1'), 's25b:eng:s~1:');
  assert.notEqual(engagementPrefix(1), engagementPrefix('1'));
  assert.ok(engagementKey('GJ:1','gita','book','exp','1.1').startsWith(engagementPrefix('GJ:1')));
  assert.notEqual(engagementKey('x','a:b','c','d','e'), engagementKey('x','a','b:c','d','e'));
});

test('orphans include missing or replaced profiles, while missing dates are preserved', () => {
  assert.equal(historyRowIsOrphan({profileCreatedAt:'a'}, null), true);
  assert.equal(historyRowIsOrphan({profileCreatedAt:'a'}, {createdAt:'b'}), true);
  assert.equal(historyRowIsOrphan({profileCreatedAt:''}, {createdAt:'b'}), false);
});

test('legacy Continue reads product experience, then experience, then matching root SID', () => {
  const point = { experience:'gita-700', sid:'1.1', savedAt:'2026-01-01T00:00:00Z' };
  const record = { view:'experience', experience:'gita-700', sid:'1.4', lastExperience:point, products:{'bhagavad-gita':{experiences:{'gita-700':{sid:'1.2'}}}}, experiences:{'gita-700':{sid:'1.3'}} };
  assert.equal(chooseContinue(record).sid, '1.2');
  delete record.products;
  assert.equal(chooseContinue(record).sid, '1.3');
  delete record.experiences;
  assert.equal(chooseContinue(record).sid, '1.4');
});

test('last view compares A and B independently from saved position', async () => {
  const { chooseLastView } = await import('../../js/stage-b-history.js');
  assert.equal(chooseLastView({ view:'experience', savedAt:'2026-01-03', s25b:{lastView:{value:'home',savedAt:'2026-01-02'}} }), 'experience');
  assert.equal(chooseLastView({ view:'experience', savedAt:'2026-01-02', s25b:{lastView:{value:'home',savedAt:'2026-01-02'}} }), 'home');
});

test('history orders real dates newest first and missing or invalid dates last', async () => {
  const { compareHistoryRows } = await import('../../js/stage-b-history.js');
  const rows = [ {sid:'1.3',lastMeaningfulAt:'invalid'}, {sid:'1.2'}, {sid:'2.1',lastMeaningfulAt:'2026-01-01T00:00:00Z'}, {sid:'1.1',lastMeaningfulAt:'2026-01-02T00:00:00Z'} ];
  assert.deepEqual(rows.sort(compareHistoryRows).map((row) => row.sid), ['1.1','2.1','1.2','1.3']);
});

test('per-book resume compares all A sources for Gita and never assigns legacy Sukta', async () => {
  const { chooseExperiencePosition } = await import('../../js/stage-b-history.js');
  const record = {view:'experience', experience:'gita-700', sid:'2.47', savedAt:'2026-02-01', s25b:{positions:{'bhagavad-gita':{'bhagavad-gita':{'gita-700':{sid:'1.1',savedAt:'2026-01-01'}}}}}};
  assert.equal(chooseExperiencePosition(record, 'bhagavad-gita', 'bhagavad-gita', 'gita-700').sid, '2.47');
  assert.equal(chooseExperiencePosition({experiences:{'sukta-chant':{sid:'1.1'}}}, 'sukta', 'purusha-sukta', 'sukta-chant'), null);
  assert.equal(chooseExperiencePosition(record, 'another-product', 'bhagavad-gita', 'gita-700'), null, 'legacy positions do not leak into another product');
});
