import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { discoverExperiences } from '../../scripts/regression-index.mjs';

const root = resolve(import.meta.dirname, '../../..');

test('all enabled products declare bound experiences without embedded content', async () => {
  const cases = await discoverExperiences();
  for (const { product, experience, config } of cases) {
    await assert.rejects(access(resolve(root, 'products', product, 'data/collections')), { code: 'ENOENT' });
    assert.ok(config.bindings && Object.keys(config.bindings).length, `${experience} declares bindings`);
    assert.equal('audioBinding' in config, false);
  }
});

test('all declared experience books load through the Media contract', () => {
  const output = execFileSync(process.execPath, ['engine/scripts/verify-media-parity.mjs'], { cwd: root, encoding: 'utf8', env: process.env });
  assert.match(output, /Media-only content loading verified/);
});
