import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile, appendFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { discoverExperiences, RegressionMediaSource, loadExperienceCase } from './regression-index.mjs';

const repoRoot = resolve(import.meta.dirname, '../..');
const mediaRoot = resolve(process.argv[2] || process.env.MYGITA_MEDIA_ROOT || resolve(repoRoot, '../media'));

function illustrationValue(item) {
  return item && {
    sid: item.sid,
    order: item.order,
    altText: item.altText,
    caption: item.caption,
    localized: item.localized,
    isFallback: item.isFallback,
    mediaType: item.mediaType
  };
}

function datasetContent(dataset) {
  return {
    experience: dataset.experience,
    collectionId: dataset.collectionId,
    collections: dataset.collections,
    rows: dataset.rows.map((row) => ({
      cid: row.cid,
      snum: row.snum,
      sid: row.sid,
      source: row.source,
      languages: row.languages,
      audio: {
        primaryAudioCollection: row.media.primaryAudioCollection,
        primaryAudioOrder: row.media.primaryAudioOrder,
        primaryAudioUrl: row.media.primaryAudioUrl,
        chantFullSaUrl: row.media.chantFullSaUrl
      },
      illustrations: row.media.illustrations.map(illustrationValue),
      mediaItems: row.media.items.map(illustrationValue),
      decks: row.media.decks.map((deck) => ({ order: deck.order, title: deck.title, sourceUrl: deck.sourceUrl })),
      contemplation: row.contemplation
    }))
  };
}

const cases = await discoverExperiences();

const mediaSource = new RegressionMediaSource(mediaRoot);
const results = [];
const browserReports = [];
if (process.env.MYGITA_REGRESSION_REPORT) {
  for (const name of ['browser-coverage.json', 'gita-browser-coverage.json', 'navigation-browser-coverage.json', 'vedic-browser-coverage.json']) {
    try { browserReports.push(JSON.parse(await readFile(resolve(process.env.MYGITA_REGRESSION_REPORT, name), 'utf8'))); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}
function git(...args) {
  try { return execFileSync('git', ['-C', mediaRoot, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return null; }
}
const revision = git('rev-parse', 'HEAD');
const changes = git('status', '--porcelain');
const media = { root: mediaRoot, revision, dirty: changes === null ? null : Boolean(changes) };
const browserResults = browserReports.filter((report) => revision && !media.dirty && report?.revision === revision && report.dirty === false && Array.isArray(report.results)).flatMap((report) => report.results);
console.log(`Media revision: ${revision || 'unknown'}; working tree: ${media.dirty === null ? 'unknown' : media.dirty ? 'dirty' : 'clean'}`);
for (const entry of cases) {
  const identity = { product: entry.productId, experience: entry.experience, book: entry.book };
  try {
  const productRequests = [];
  const portable = await loadExperienceCase(entry, mediaSource, productRequests);
  assert.ok(portable.rows.length, `${entry.experience}/${entry.book} has no rows`);
  assert.equal(portable.contentSource.type, 'media-book');
  assert.equal(portable.contentSource.bookId, entry.book);
  assert.ok(productRequests.length, `${entry.experience}/${entry.book} did not load product configuration`);
  productRequests.forEach((path) => assert.match(path, /^data\/experiences\/(?:collection\.csv|[^/]+\/(?:catalog\.csv|experience\.json))$/, `Scripture content leaked from product path ${path}`));
  datasetContent(portable);
  results.push({ ...identity, scenario: 'Media data loading', status: 'pass', example: portable.rows[0].sid });
  results.push(browserResults.find((r) => r.product === identity.product && r.experience === identity.experience && r.book === identity.book && r.scenario === 'Verse UI') || { ...identity, scenario: 'Verse UI', status: 'not exercised', reason: 'Browser check did not run' });
  for (const [scenario, type] of [['Audio', 'audio'], ['Illustration', 'image'], ['Questions', 'question'], ['Deck', 'deck']]) {
    const declared = Object.entries(entry.config.bindings || {}).some(([name, binding]) => binding.contentType === type && (type !== 'image' || name !== 'chapter-icon'));
    results.push(browserResults.find((r) => r.product === identity.product && r.experience === identity.experience && r.book === identity.book && r.scenario === `${scenario} UI`) || { ...identity, scenario: `${scenario} UI`, status: declared ? 'not exercised' : 'not applicable', reason: declared ? 'Browser interaction was not checked' : 'No binding declared' });
  }
  const fallback = browserResults.find((r) => r.product === identity.product && r.experience === identity.experience && r.book === identity.book && r.scenario === 'Fallback UI');
  if (fallback || Object.keys(entry.config.fallbacks || {}).length) results.push(fallback || { ...identity, scenario: 'Fallback UI', status: 'not exercised', reason: 'Browser fallback check did not run' });
  const navigation = browserResults.find((r) => r.product === identity.product && r.experience === identity.experience && r.book === identity.book && r.scenario === 'Navigation UI');
  if (navigation) results.push(navigation);
  const vedic = browserResults.find((r) => r.product === identity.product && r.experience === identity.experience && r.book === identity.book && r.scenario === 'Vedic marks UI');
  if (vedic) results.push(vedic);
  const silent = browserResults.find((r) => r.product === identity.product && r.experience === identity.experience && r.book === identity.book && r.scenario === 'Silent audio UI');
  if (silent) results.push(silent);
  const wrapping = browserResults.find((r) => r.product === identity.product && r.experience === identity.experience && r.book === identity.book && r.scenario === 'Chant wrapping UI');
  if (wrapping) results.push(wrapping);
  console.log(`✓ ${entry.experience}/${entry.book}: ${portable.rows.length} media rows; ${new Set(productRequests).size} product configuration files`);
  } catch (error) {
    results.push({ ...identity, scenario: 'Media data loading', status: 'fail', reason: error.message });
    console.error(`✗ ${entry.experience}/${entry.book}: ${error.message}`);
  }
}

if (process.env.MYGITA_REGRESSION_REPORT) {
  const output = resolve(process.env.MYGITA_REGRESSION_REPORT);
  await mkdir(output, { recursive: true });
  await writeFile(resolve(output, 'media-coverage.json'), JSON.stringify({ media, results }, null, 2) + '\n');
  const escape = (value) => String(value || '').replaceAll('|', '\\|').replaceAll('\n', ' ');
  const lines = ['## Media regression coverage', '', `Media commit: ${revision || 'unknown'}; working tree: ${media.dirty === null ? 'unknown' : media.dirty ? 'dirty' : 'clean'}`, '', '| Product | Experience | Book | Check | Status | Example / reason |', '| --- | --- | --- | --- | --- | --- |', ...results.map((r) => `| ${[r.product, r.experience, r.book, r.scenario, r.status, r.example || r.reason].map(escape).join(' | ')} |`), ''];
  const summary = lines.join('\n');
  await writeFile(resolve(output, 'media-coverage.md'), summary);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
  console.log(summary);
}
if (results.some((result) => result.status === 'fail')) process.exitCode = 1;
else
console.log(`Media-only content loading verified from ${mediaRoot}.`);
