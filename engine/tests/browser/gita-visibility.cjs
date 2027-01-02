const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

// Read the expected chooser independently of the player. Optional changes apply
// only to the test's in-memory catalog and the corresponding registry response.
module.exports = function gitaVisibility(read, changes = {}) {
  const catalog = JSON.parse(read('catalog.json'));
  const config = catalog.product_config;
  const v2 = config.schema_version === 2;
  const ref = v2 ? config.product_book_experiences : config.book_experiences;
  const definitions = read(config.book_experiences.path);
  const source = v2 ? read(ref.path) : definitions;
  const header = source.split(/\r?\n/, 1)[0].split('#');
  const column = header.indexOf('enabled');
  assert.ok(column >= 0, 'missing enabled column');
  const enabled = new Map();
  const table = source.replace(/[^\r\n]+/g, (line) => {
    const cells = line.split('#');
    if (cells[header.indexOf('book_id')] !== 'bhagavad-gita' ||
        (v2 && cells[header.indexOf('product_id')] !== 'bhagavad-gita')) return line;
    const id = cells[header.indexOf('experience_id')];
    if (Object.hasOwn(changes, id)) cells[column] = String(changes[id]);
    enabled.set(id, cells[column] === 'true');
    return cells.join('#');
  });
  for (const id of Object.keys(changes)) assert.ok(enabled.has(id), `missing Gita association for ${id}`);
  if (table !== source) ref.hash = createHash('sha256').update(table).digest('hex');

  const [fields, ...rows] = definitions.trim().split(/\r?\n/);
  const keys = fields.split('#');
  const visible = rows.map((line) => line.split('#'))
    .filter((row) => row[keys.indexOf('book_id')] === 'bhagavad-gita' && enabled.get(row[keys.indexOf('experience_id')]))
    .sort((a, b) => Number(a[keys.indexOf('order')]) - Number(b[keys.indexOf('order')]))
    .map((row) => row[keys.indexOf('experience_id')]);
  return { catalog, ref, table, visible };
};
