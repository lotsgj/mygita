import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import visibility from '../browser/gita-visibility.cjs';

for (const version of [1, 2]) {
  test(`Gita regression uses v${version} order and visibility without changing Media`, () => {
    const config = { schema_version: version, book_experiences: { path: 'definitions' } };
    if (version === 2) config.product_book_experiences = { path: 'offers' };
    const files = {
      'catalog.json': JSON.stringify({ product_config: config }),
      definitions: 'book_id#experience_id#order#enabled\nbhagavad-gita#gita-chant#10#true\nbhagavad-gita#gita-yoga#1#false\nbhagavad-gita#gita-sara#2#true\n',
      offers: 'product_id#book_id#experience_id#enabled\nother#bhagavad-gita#gita-yoga#true\nbhagavad-gita#bhagavad-gita#gita-yoga#false\nbhagavad-gita#bhagavad-gita#gita-sara#true\nbhagavad-gita#bhagavad-gita#gita-chant#true\n'
    };
    const read = (file) => files[file];
    assert.deepEqual(visibility(read).visible, ['gita-sara', 'gita-chant']);
    const enabled = visibility(read, { 'gita-yoga': true });
    assert.deepEqual(enabled.visible, ['gita-yoga', 'gita-sara', 'gita-chant']);
    assert.equal(enabled.ref.hash, createHash('sha256').update(enabled.table).digest('hex'));
    assert.equal(visibility(read, { 'gita-yoga': false }).table, files[enabled.ref.path]);
    assert.throws(() => visibility(read, { missing: false }), /missing/);
  });
}
