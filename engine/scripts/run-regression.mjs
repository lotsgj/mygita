import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '../..');
const report = resolve(root, 'test-results');
await mkdir(report, { recursive: true });
for (const name of ['browser-coverage.json', 'gita-browser-coverage.json', 'navigation-browser-coverage.json', 'vedic-browser-coverage.json', 'media-coverage.json', 'media-coverage.md']) {
  await rm(resolve(report, name), { force: true });
}
const env = { ...process.env, MYGITA_REGRESSION_REPORT: report };
const scripts = ['build:mygita', 'build:gita', 'build:docs', 'test', 'test:unit', 'test:contract', 'test:gita', 'test:platform-browser', 'test:stage-a-browser', 'test:stage-b-history-browser', 'test:stage-b-home-browser', 'test:stage-b-media-refresh-browser', 'test:stage-b-media-only-browser', 'test:stage-b-file-visibility-browser', 'test:gita:browser', 'test:navigation-browser', 'test:sukta:browser', 'test:docs-browser', 'verify:media-parity'];
const failed = [];
for (const script of scripts) {
  console.log(`\n=== ${script} ===`);
  const result = spawnSync('pnpm', ['run', script], { cwd: root, env, stdio: 'inherit', timeout: 8 * 60 * 1000 });
  if (result.error || result.status !== 0) {
    failed.push(script);
    if (result.error) console.error(`${script}: ${result.error.message}`);
  }
}
console.log(`\nCoverage: ${resolve(report, 'media-coverage.md')}`);
if (failed.length) { console.error(`Failed: ${failed.join(', ')}`); process.exitCode = 1; }
else console.log('All regression commands passed.');
