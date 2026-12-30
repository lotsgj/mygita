import test from 'node:test';
import assert from 'node:assert/strict';
import { validateStageARegistries } from '../../js/stage-a-registry.js';

function fixture() {
  const entries = {
    products: ['registry/products.csv', 'product_id#enabled#order#source_language#default_content_language#content_languages#default_book_id#default_experience_id#journey_book_id#journey_experience_id\ngita#true#1#sa#en#sa,en#bg#chant#bg#chant\n'],
    product_books: ['registry/product-books.csv', 'product_id#book_id#enabled#order\ngita#bg#true#1\n'],
    book_experiences: ['registry/book-experiences.csv', 'book_id#experience_id#template_id#enabled#order\nbg#chant#player-4#true#1\n'],
    product_names: ['registry/products_en.csv', 'product_id#name#short_name#description\ngita#Gita##\n'],
    book_names: ['registry/books_en.csv', 'book_id#name#short_name#description\nbg#Bhagavad Gita##\n'],
    experience_names: ['registry/experiences_en.csv', 'book_id#experience_id#name#kicker#note#description#features\nbg#chant#Chant####\n']
  };
  const config = { schema_version: 1 }; const files = new Map();
  for (const [key, [path, text]] of Object.entries(entries)) { files.set(path, text); const ref = { path, hash: 'a'.repeat(64) }; config[key] = key.endsWith('_names') ? { en: ref } : ref; }
  return { catalog: { books: [{ book_id: 'bg' }], product_config: config }, files };
}
test('reader registry validation checks root metadata without book manifests or inventory', () => {
  const input = fixture();
  assert.deepEqual(validateStageARegistries(input).blocking, []);
  input.files.set('registry/product-books.csv', 'product_id#book_id#enabled#order\ngita#missing#true#1\n');
  assert.ok(validateStageARegistries(input).blocking.length);
});
test('reader registry validation rejects missing data, unknown fields and mismatched names', () => {
  const input = fixture();
  input.files.delete('registry/products_en.csv');
  assert.ok(validateStageARegistries(input).blocking.length);
  input.files.set('registry/products_en.csv', 'product_id#name#short_name#description#unknown\ngita#Gita###x\n');
  assert.ok(validateStageARegistries(input).blocking.length);
  input.files.set('registry/products_en.csv', 'product_id#name#short_name#description\nunknown#Gita##\n');
  assert.ok(validateStageARegistries(input).blocking.length);
});

test('reader registry validation requires a source language and a supported default language', () => {
  const input = fixture();
  const path = 'registry/products.csv'; const original = input.files.get(path);
  input.files.set(path, original.replace('#sa#en#sa,en#', '##en#sa,en#'));
  assert.ok(validateStageARegistries(input).blocking.some((item) => item.path === path));
  input.files.set(path, original.replace('#sa#en#sa,en#', '#sa#kn#sa,en#'));
  assert.ok(validateStageARegistries(input).blocking.some((item) => item.path === path));
});
