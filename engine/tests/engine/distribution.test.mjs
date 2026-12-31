import assert from 'node:assert/strict';
import { access, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { normalizeDistribution } from '../../js/distribution.js';
import { availableExperiences, configureExperiences, getExperience } from '../../js/player/renderers/registry.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const repositoryRoot = path.resolve(root, '..');

const sample = {
  schemaVersion: 1,
  id: 'sample-verses',
  name: 'Sample Verses',
  databaseName: 'sample-verses-profiles',
  cachePrefix: 'sample-verses',
  defaultExperience: 'listen',
  journeyExperience: 'listen',
  experiences: [
    { id: 'listen', renderer: 'player-1', label: 'Listen' },
    { id: 'learn', renderer: 'player-2', label: 'Learn' },
    { id: 'reflect', renderer: 'player-3', label: 'Reflect' }
  ]
};

test('distribution contract normalizes independent identity and storage namespaces', () => {
  const config = normalizeDistribution(sample);
  assert.equal(config.id, 'sample-verses');
  assert.equal(config.databaseName, 'sample-verses-profiles');
  assert.equal(config.cachePrefix, 'sample-verses');
  assert.deepEqual(config.experiences.map(({ id, renderer }) => ({ id, renderer })), [
    { id: 'listen', renderer: 'player-1' },
    { id: 'learn', renderer: 'player-2' },
    { id: 'reflect', renderer: 'player-3' }
  ]);
});

test('public experience ids are configured separately from reusable renderers', () => {
  configureExperiences(normalizeDistribution(sample));
  assert.deepEqual(availableExperiences().map(([id]) => id), ['listen', 'learn', 'reflect']);
  assert.equal(getExperience('listen').renderer, 'player-1');
  assert.equal(getExperience('gita-700'), null);
});

test('invalid renderer and experience references fail clearly', () => {
  assert.throws(() => normalizeDistribution({ ...sample, defaultExperience: 'missing' }), /default experience/);
  configureExperiences(normalizeDistribution({
    ...sample,
    experiences: [{ id: 'listen', renderer: 'player-99', label: 'Listen' }]
  }));
  assert.equal(getExperience('listen').supported, false);
  assert.equal(getExperience('listen').available, true);
});

test('repository launcher and distribution builder are present', async () => {
  const [launcher, builder] = await Promise.all([
    readFile(path.join(repositoryRoot, 'index.html'), 'utf8'),
    readFile(path.join(root, 'scripts/build-distribution.mjs'), 'utf8')
  ]);
  assert.match(launcher, /new URL\('engine\/player\.html', location\.href\)/);
  assert.match(launcher, /target\.search = location\.search/);
  assert.match(launcher, /target\.hash = location\.hash/);
  assert.match(launcher, /location\.replace\(target\)/);
  assert.doesNotMatch(launcher, /id="(?:distribution-chooser|edit-button)"/);
  assert.match(builder, /data\/distribution\.json/);
  assert.match(builder, /dist/);
});

test('the reusable engine owns only font assets', async () => {
  assert.deepEqual((await readdir(path.join(root, 'assets'))).sort(), ['fonts']);
});

test('products live inside the Verses repository', async () => {
  await access(path.join(repositoryRoot, 'products/gita/data/distribution.json'));
  await access(path.join(repositoryRoot, 'products/sukta/data/distribution.json'));
});

test('a book-specific experience definition uses its own renderer', async () => {
  const { makeExperience } = await import('../../js/player/renderers/registry.js');
  const first = makeExperience({ id: 'shared', renderer: 'player-2' });
  const second = makeExperience({ id: 'shared', renderer: 'player-4' });
  assert.equal(first.renderer, 'player-2'); assert.equal(second.renderer, 'player-4');
  assert.equal(first.supported, true); assert.equal(second.supported, true);
});
