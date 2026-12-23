import test from 'node:test';
import assert from 'node:assert/strict';
import { splitReference } from '../../js/player/verse-reference.js';

test('splits only a leading parenthesized reference followed by a non-empty line', () => {
  const input = '(श्रीमद्भगवद्गीता 17.23)\nहरिः ॐ तत् सत्\nआत्मनो मोक्षार्थं जगद्धिताय च\n';
  assert.deepEqual(splitReference(input), { reference: '(श्रीमद्भगवद्गीता 17.23)', verse: 'हरिः ॐ तत् सत्\nआत्मनो मोक्षार्थं जगद्धिताय च\n' });
  for (const text of ['verse\n(second)', '(only)', '(only)\n  \n', '', 'unmatched\nverse']) assert.deepEqual(splitReference(text), { reference: '', verse: text });
  assert.deepEqual(splitReference('  (reference)  \r\nverse'), { reference: '(reference)', verse: 'verse' });
});
