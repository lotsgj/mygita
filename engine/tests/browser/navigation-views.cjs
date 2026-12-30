const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const { resolveMediaRoot } = require('./media-root.cjs');

const appRoot = path.resolve(__dirname, '../../../dist/mygita');
const mediaRoot = resolveMediaRoot(process.env.MYGITA_MEDIA_ROOT, path.resolve(__dirname, '../../../../media'));
let prefix, files;
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.csv': 'text/csv', '.json': 'application/json', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const relative = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/^\/+/, '') || 'index.html';
  const file = path.resolve(appRoot, relative);
  if (!file.startsWith(appRoot + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
  res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});

(async () => {
  const reportDir = process.env.MYGITA_REGRESSION_REPORT && path.resolve(process.env.MYGITA_REGRESSION_REPORT);
  if (reportDir) fs.rmSync(path.join(reportDir, 'navigation-browser-coverage.json'), { force: true });
  const { discoverExperiences, RegressionMediaSource, loadExperienceCase } = await import('../../scripts/regression-index.mjs');
  const candidate = (await discoverExperiences()).find((item) => item.config.resources?.sequence);
  if (!candidate) { console.log('NOT EXERCISED: no configured sequence supports navigation'); return; }
  const outcome = { product: candidate.productId, experience: candidate.experience, book: candidate.book, scenario: 'Navigation UI', status: 'not exercised' };
  const saveOutcome = () => {
    if (!reportDir) return;
    let revision = null, dirty = null;
    try {
      revision = execFileSync('git', ['-C', mediaRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      dirty = Boolean(execFileSync('git', ['-C', mediaRoot, 'status', '--porcelain'], { encoding: 'utf8' }).trim());
    } catch { /* Unversioned Media cannot be matched to a clean commit. */ }
    fs.mkdirSync(reportDir, { recursive: true });
    fs.writeFileSync(path.join(reportDir, 'navigation-browser-coverage.json'), JSON.stringify({ revision, dirty, results: [outcome] }, null, 2) + '\n');
  };
  const mediaSource = new RegressionMediaSource(mediaRoot);
  const manifestPath = (await mediaSource.loadCatalog()).books.find((book) => book.book_id === candidate.book).manifest;
  const dataset = await loadExperienceCase(candidate, mediaSource);
  if (dataset.rows.length < 3) { outcome.reason = 'Fewer than three verse examples in current Media'; saveOutcome(); return; }
  const [initial, groupedFirst, outside] = dataset.rows.map((row) => row.sid);
  outcome.example = initial;
  prefix = `${path.posix.dirname(candidate.config.resources.sequence)}/`;
  files = {
    [`${prefix}views.csv`]: `view_id#order#enabled#type#sequence\nchapters#1#true#chapter#${candidate.config.resources.sequence}\ntattvamasi#2#true#grouped#${prefix}tattvamasi-order.csv\n`,
    [`${prefix}views_en.csv`]: 'view_id#name\nchapters#By chapter\ntattvamasi#Tattvamasi\n',
    [`${prefix}groups.csv`]: 'view_id#group_id#parent_id#chapter\ntattvamasi#part##\ntattvamasi#topic#part#\ntattvamasi#other#part#\n',
    [`${prefix}groups_en.csv`]: 'view_id#group_id#name\ntattvamasi#part#Part\ntattvamasi#topic#Topic\ntattvamasi#other#Other\n',
    [`${prefix}tattvamasi-order.csv`]: `position#group_id#sid#role\n1#topic#${groupedFirst}#anchor\n2#other#${initial}#power\n`
  };
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let browser, context;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
    context = await browser.newContext({ serviceWorkers: 'block' });
    context.setDefaultTimeout(15000);
    await context.addInitScript(() => {
      window.__MYGITA_PROFILE_API__ = {
        async getSession() { return { ok: true, profileIds: [] }; },
        async getProfile(profileId) { return { ok: true, profile: { profileId, fields: { name: 'Navigation test', preferred_language: 'English' } } }; },
        async verifyProfile(profileId) { return this.getProfile(profileId); },
        async renderVerificationTurnstile() { return { token: async () => 'test', reset() {} }; }
      };
    });
    let releaseNavigation;
    const navigationGate = new Promise((resolve) => { releaseNavigation = resolve; });
    let holdNavigation = true;
    let includeNavigation = true;
    let mediaDelay = 0;
    await context.route('https://media.gitajyoti.org/**', async (route) => {
      if (mediaDelay) await new Promise((resolve) => setTimeout(resolve, mediaDelay));
      const relative = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/+/, '');
      if (holdNavigation && relative === `${prefix}tattvamasi-order.csv`) await navigationGate;
      let body = files[relative];
      if (relative === manifestPath) {
        const manifest = JSON.parse(fs.readFileSync(path.join(mediaRoot, relative), 'utf8'));
        const experience = manifest.experiences.find((entry) => entry.id === candidate.experience);
        delete experience.navigation;
        experience.files = experience.files.filter((file) => !Object.hasOwn(files, file));
        manifest.files = manifest.files.filter((entry) => !Object.hasOwn(files, entry.path));
        if (includeNavigation) {
          experience.navigation = { views: `${prefix}views.csv`, view_names: { en: `${prefix}views_en.csv` }, groups: `${prefix}groups.csv`, group_names: { en: `${prefix}groups_en.csv` } };
          for (const file of Object.keys(files)) manifest.files.push({ path: file, hash: 'a'.repeat(64) });
        }
        body = JSON.stringify(manifest);
      }
      if (body === undefined) {
        const file = path.resolve(mediaRoot, relative);
        if (!file.startsWith(mediaRoot + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, body: 'Not found' });
        body = fs.readFileSync(file);
      }
      return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }, contentType: mime[path.extname(relative)] || 'application/octet-stream', body });
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const url = `http://127.0.0.1:${server.address().port}/player.html?play=${encodeURIComponent(candidate.experience)}&collection=${encodeURIComponent(candidate.book)}&sid=${encodeURIComponent(initial)}`;
    await page.goto(url);
    await page.locator('#profile-attach-id').fill('GJ-0000-0001');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.locator('#profile-setup').waitFor({ state: 'hidden' });
    await page.goto(url);
    try { await page.locator('#sid-label').waitFor({ state: 'visible' }); }
    catch (error) { throw new Error(`Player did not open: ${await page.locator('body').innerText()}; errors: ${errors.join('; ')}`, { cause: error }); }
    assert.equal(await page.locator('#sid-label').innerText(), initial);
    assert.equal(await page.locator('html').getAttribute('data-content-hydrating'), 'true', 'verse opens before the delayed navigation file');
    holdNavigation = false; releaseNavigation();
    await page.waitForFunction(() => document.documentElement.dataset.contentHydrating === 'false');
    assert.equal(await page.locator('#sid-label').innerText(), initial, 'late navigation never changes the displayed verse');
    await page.locator('#chapter-trigger').click();
    assert.equal(await page.locator('#chapter-list').evaluate((list) => list.scrollWidth <= list.clientWidth), true, 'chapter grid fits at 1280px');
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.locator('#navigation-view-select').focus();
    assert.equal(await page.locator('#navigation-view-select').evaluate((select) => select.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))), true, 'player keyboard shortcuts do not intercept the selector');
    await page.locator('#navigation-view-select').selectOption('tattvamasi');
    assert.equal(await page.locator('#sid-label').innerText(), initial);
    assert.equal(await page.locator('#position-label').innerText(), '2 / 2');
    assert.equal(await page.locator('#chapter-title').innerText(), 'Other');
    assert.equal(await page.locator('.navigation-group-heading').innerText(), 'Part');
    assert.equal(await page.locator('.navigation-group-button').count(), 2);
    assert.equal(await page.locator('.navigation-group-button[aria-current="location"]').innerText(), 'Other');
    assert.equal(await page.locator('#chapters-title').innerText(), 'Contents');
    await page.locator('.navigation-group-button').first().click();
    assert.equal(await page.locator('#sid-label').innerText(), groupedFirst);
    assert.equal(await page.locator('#position-label').innerText(), '1 / 2');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.locator('#sid-label').innerText(), groupedFirst, 'previous stops at the first verse of the selected view');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#sid-label').innerText(), initial);
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#sid-label').innerText(), initial, 'next stops at the last verse of the selected view');
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction((sid) => new Promise((resolve) => {
      const request = indexedDB.open('gitaverse-profiles');
      request.onerror = () => resolve(false);
      request.onsuccess = () => { const db = request.result; const query = db.transaction('resumePoints').objectStore('resumePoints').get('GJ-0000-0001'); query.onsuccess = () => { resolve(query.result?.sid === sid); db.close(); }; query.onerror = () => { resolve(false); db.close(); }; };
    }), groupedFirst);
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.locator('#sid-label').waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.documentElement.dataset.contentHydrating === 'false');
    assert.equal(await page.locator('#sid-label').innerText(), groupedFirst, 'reopening resumes the saved verse in the subset view');
    assert.equal(await page.locator('#position-label').innerText(), '1 / 2');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#sid-label').innerText(), initial);
    await page.reload();
    await page.locator('#sid-label').waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.documentElement.dataset.contentHydrating === 'false');
    await page.locator('#chapter-trigger').click();
    assert.equal(await page.locator('#navigation-view-select').inputValue(), 'tattvamasi');
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-current') === 'location');
    await page.locator('#chapters-overlay .close-dialog').click();
    await page.keyboard.press('g');
    await page.locator('#goto-input').fill(outside);
    await page.locator('#goto-form').evaluate((form) => form.requestSubmit());
    assert.equal(await page.locator('#sid-label').innerText(), outside);
    await page.locator('#chapter-trigger').click();
    assert.equal(await page.locator('#navigation-view-select').inputValue(), 'chapters');
    await page.locator('#navigation-view-select').selectOption('tattvamasi');
    assert.equal(await page.locator('#sid-label').innerText(), groupedFirst);
    await page.goto(url.replace(`sid=${encodeURIComponent(initial)}`, `sid=${encodeURIComponent(outside)}`));
    await page.locator('#sid-label').waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.documentElement.dataset.contentHydrating === 'false');
    assert.equal(await page.locator('#sid-label').innerText(), outside, 'a direct link to a verse outside the saved subset remains on that verse');
    await page.locator('#chapter-trigger').click();
    assert.equal(await page.locator('#navigation-view-select').inputValue(), 'chapters');
    await page.locator('#navigation-view-select').selectOption('tattvamasi');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.locator('.navigation-group-button').count(), 2);
    await page.locator('#chapters-overlay .close-dialog').click();
    files[`${prefix}tattvamasi-order.csv`] = files[`${prefix}tattvamasi-order.csv`].replace(groupedFirst, '999999.999999');
    await page.goto(url);
    await page.locator('#sid-label').waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.documentElement.dataset.contentHydrating === 'false');
    assert.equal(await page.locator('#sid-label').innerText(), initial);
    await page.locator('#chapter-trigger').click();
    assert.equal(await page.locator('#navigation-view-label').isHidden(), true, 'invalid optional views fall back to chapters');
    if (process.env.MYGITA_BENCHMARK_NAVIGATION === '1') {
      files[`${prefix}tattvamasi-order.csv`] = files[`${prefix}tattvamasi-order.csv`].replace('999999.999999', groupedFirst);
      mediaDelay = 150;
      const timings = { without: [], with: [] };
      for (let iteration = 0; iteration < 3; iteration += 1) for (const enabled of [false, true]) {
        includeNavigation = enabled;
        const start = Date.now();
        await page.goto(`${url.replace(`sid=${encodeURIComponent(initial)}`, `sid=${encodeURIComponent(outside)}`)}&benchmark=${iteration}-${enabled}`);
        await page.locator('#sid-label').waitFor({ state: 'visible' });
        assert.equal(await page.locator('#sid-label').innerText(), outside);
        timings[enabled ? 'with' : 'without'].push(Date.now() - start);
        await page.waitForFunction(() => document.documentElement.dataset.contentHydrating === 'false');
      }
      const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
      const ratio = average(timings.with) / average(timings.without);
      console.log(`BENCHMARK 150ms per media request: ${JSON.stringify(timings)}, ratio ${ratio.toFixed(3)}`);
      assert.ok(ratio <= 1.1, `Navigation increased average verse opening time by more than 10% (${ratio.toFixed(3)}x).`);
    }
    assert.deepEqual(errors, []);
    outcome.status = 'pass';
    console.log('PASS: navigation view selection, hierarchy, order and persistence');
  } catch (error) {
    outcome.status = 'fail'; outcome.reason = error.message;
    throw error;
  } finally {
    saveOutcome();
    await context?.close(); await browser?.close();
    server.closeAllConnections?.(); await new Promise((resolve) => server.close(resolve));
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
