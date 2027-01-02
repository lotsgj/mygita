const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const { resolveMediaRoot } = require('./media-root.cjs');

const root = path.resolve(__dirname, '../../../dist/mygita');
const mediaRoot = resolveMediaRoot(process.env.MYGITA_MEDIA_ROOT, path.resolve(root, '../../../media'));
const mime = { '.css': 'text/css', '.csv': 'text/csv', '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((request, response) => {
  const relative = decodeURIComponent(new URL(request.url, 'http://localhost').pathname).replace(/^\/+/, '') || 'index.html';
  const file = path.resolve(root, relative);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return response.writeHead(404).end();
  response.setHeader('content-type', mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(response);
});

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
const assetManifest = JSON.parse(fs.readFileSync(path.join(root, 'asset-manifest.json'), 'utf8'));
const TEST_PID = 'GJ-0000-0001';

async function stubExternalAnalytics(targetContext) {
  const body = [
    'window.clarity=window.clarity||function(){(window.clarity.q=window.clarity.q||[]).push(arguments);};',
    'window.dataLayer=window.dataLayer||[];',
    'window.gtag=window.gtag||function(){window.dataLayer.push(arguments);};'
  ].join('');
  await Promise.all([
    'https://www.clarity.ms/**',
    'https://scripts.clarity.ms/**',
    'https://www.googletagmanager.com/**',
    'https://www.google-analytics.com/**'
  ].map((url) => targetContext.route(url, (route) => route.fulfill({
    status: 200,
    contentType: 'application/javascript',
    headers: { 'Cache-Control': 'no-store' },
    body
  }))));
}

assert.equal(manifest.name, 'MyGita');
assert.equal(manifest.start_url, './player.html');
assert.equal(manifest.scope, './');
assert.equal(assetManifest.distribution, 'mygita');
assert.equal(assetManifest.precache.some((name) => name.startsWith('products/') && name.includes('/data/')), true, 'product configuration is shell-precached so cached media remains navigable offline');

(async () => {
  if (process.env.MYGITA_REGRESSION_REPORT) {
    fs.rmSync(path.resolve(process.env.MYGITA_REGRESSION_REPORT, 'browser-coverage.json'), { force: true });
  }
  const { discoverExperiences, RegressionMediaSource, loadExperienceCase } = await import('../../scripts/regression-index.mjs');
  const cases = await discoverExperiences();
  const mediaSource = new RegressionMediaSource(mediaRoot);
  const products = [...new Set(cases.map((item) => item.productId))];
  const chosen = cases.findLast((item) => item.config.renderer === 'verse-chant');
  assert.ok(chosen, 'a configured chant experience is required for this renderer regression');
  for (const item of cases) assert.ok(Object.keys(assetManifest.assets).some((name) => name.startsWith(`products/${item.product}/data/`)), `${item.productId} configuration is built`);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let browser;
  let context;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
    context = await browser.newContext();
    context.setDefaultTimeout(30000);
    context.setDefaultNavigationTimeout(30000);
    await stubExternalAnalytics(context);
    await context.addInitScript(() => {
      const nativeFetch = window.fetch;
      window.fetch = function(input, options) {
        const url = typeof input === 'string' ? input : input?.url;
        if (sessionStorage.getItem('__TEST_HOLD_MEDIA_CATALOG__') === '1' && String(url).includes('/catalog.json?')) return new Promise((resolve, reject) => { window.__TEST_RELEASE_MEDIA_CATALOG__ = () => { sessionStorage.removeItem('__TEST_HOLD_MEDIA_CATALOG__'); nativeFetch.call(window,input,options).then(resolve,reject); }; });
        if (sessionStorage.getItem('__TEST_HOLD_GITA_CORE__') === '1' && String(url).includes('/book/bhagavad-gita/verses/master_sa.csv')) return new Promise((resolve, reject) => { window.__TEST_RELEASE_GITA_CORE__ = () => { sessionStorage.removeItem('__TEST_HOLD_GITA_CORE__'); nativeFetch.call(window,input,options).then(resolve,reject); }; });
        if (sessionStorage.getItem('__TEST_HOLD_YOGA_AUDIO_SUCCESS__') === '1' && String(url).includes('/book/bhagavad-gita/experience/gita-yoga/audio.csv')) return new Promise((resolve, reject) => { window.__TEST_RELEASE_YOGA_AUDIO_SUCCESS__ = () => { sessionStorage.removeItem('__TEST_HOLD_YOGA_AUDIO_SUCCESS__'); nativeFetch.call(window,input,options).then(resolve,reject); }; });
        if (sessionStorage.getItem('__TEST_FAIL_YOGA_AUDIO__') === '1' && String(url).includes('/book/bhagavad-gita/experience/gita-yoga/audio.csv')) return Promise.reject(new Error('Simulated immediately missing optional audio'));
        if (sessionStorage.getItem('__TEST_HOLD_YOGA_AUDIO__') === '1' && String(url).includes('/book/bhagavad-gita/experience/gita-yoga/audio.csv')) return new Promise((resolve, reject) => { window.__TEST_RELEASE_YOGA_AUDIO__ = () => { sessionStorage.removeItem('__TEST_HOLD_YOGA_AUDIO__'); reject(new Error('Simulated missing optional audio')); }; });
        if (sessionStorage.getItem('__TEST_HOLD_PURUSHA_CORE__') === '1' && String(url).includes('/book/purusha-sukta/verses/master_sa.csv')) return new Promise((resolve, reject) => { const release = () => { sessionStorage.removeItem('__TEST_HOLD_PURUSHA_CORE__'); nativeFetch.call(window,input,options).then(resolve,reject); }; (window.__TEST_PURUSHA_GATES__ ||= []).push(release); window.__TEST_RELEASE_PURUSHA_CORE__ = release; });

        if (sessionStorage.getItem('__TEST_BLOCK_PURUSHA_REGISTRY__') === '1' && String(url).includes('/book/purusha-sukta/runtime/registry/')) { window.__TEST_BLOCKED_REGISTRIES__ = (window.__TEST_BLOCKED_REGISTRIES__ || 0) + 1; return Promise.reject(new Error('Simulated unavailable registry')); }
        if (sessionStorage.getItem('__TEST_EMPTY_KN_MEANING__') === '1' && String(url).includes('/book/bhagavad-gita/verses/master_kn.csv')) return nativeFetch.call(this, input, options).then(async (response) => {
          const lines = (await response.text()).split('\n'); const index = lines.findIndex((line) => line.startsWith('1#1#1.1#'));
          if (index >= 0) { const fields = lines[index].split('#'); fields[4] = ''; lines[index] = fields.join('#'); }
          return new Response(lines.join('\n'), {status:response.status, headers:response.headers});
        });
        return nativeFetch.call(this, input, options);
      };
    });

    await context.addInitScript((pid) => {
      window.__MYGITA_TEST_PROFILE_NAMES = { [pid]: 'Product Regression' };
      window.__MYGITA_PROFILE_API__ = {
        async getSession() { return { ok: true, profileIds: window.__MYGITA_TEST_SESSION || [] }; },
        async getProfile(profileId) { return { ok: true, profile: { profileId, fields: { name: window.__MYGITA_TEST_PROFILE_NAMES[profileId] || profileId, preferred_language: 'English' } } }; },
        async verifyProfile(profileId) { return this.getProfile(profileId); },
        async forgetSession() { return { ok: true }; },
        async renderVerificationTurnstile() { return { token: async () => 'test-token', reset() {} }; }
      };
    }, TEST_PID);
    // Renderer and delayed-audio scenarios require Yoga even when Home hides it.
    const yoga = require('./gita-visibility.cjs')((file) => fs.readFileSync(path.join(mediaRoot, file), 'utf8'), { 'gita-yoga': true });
    const fixture = new Map([['catalog.json', JSON.stringify(yoga.catalog)], [yoga.ref.path, yoga.table]]);
    await context.route('https://media.gitajyoti.org/**', (route) => {
    const url = new URL(route.request().url());
    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = path.resolve(mediaRoot, relative);
    if (!file.startsWith(mediaRoot + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, body: 'Not found' });
    return route.fulfill({ status: 200, contentType: mime[path.extname(file)] || 'application/octet-stream', headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }, body: fixture.get(relative) ?? fs.readFileSync(file) });
    });
    const page = await context.newPage();
  const browserResults = [];
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', (response) => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  const base = `http://127.0.0.1:${server.address().port}/`;
  await page.goto(base, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('.analytics-notice').count(), 0, 'analytics information must not interrupt profile creation');
  try { await page.locator('#profile-setup').waitFor({ state: 'visible' }); }
  catch (error) {
    const visible = await page.locator('body > section:not([hidden]), body > main:not([hidden]), #app:not([hidden]), #error-view:not([hidden])').evaluateAll((elements) => elements.map((element) => `${element.id || element.tagName}:${element.textContent.trim().slice(0, 220)}`));
    throw new Error(`Profile setup did not open: ${visible.join(' | ')}; runtime errors: ${errors.join(' | ')}`, { cause: error });
  }
  await page.locator('#profile-attach-section').waitFor({ state: 'visible' });
  await page.locator('#profile-attach-id').fill(TEST_PID);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.locator('#product-list .product-pill').first().waitFor();
  await page.waitForFunction((count) => document.querySelectorAll('#product-list .product-pill').length === count, products.length);
  assert.equal(await page.locator('[data-app-name]').innerText(), 'MyGita');
  assert.equal(await page.title(), 'MyGita');
  await context.addInitScript((pid) => {
    window.__MYGITA_TEST_SESSION = [pid];
    window.__MYGITA_TEST_PROFILE_NAMES = { ...(window.__MYGITA_TEST_PROFILE_NAMES || {}), [pid]: 'Session Profile' };
  }, 'GJ-0000-0002');
  await page.goto(`${base}?pid=GJ-0000-0002`, { waitUntil: 'networkidle' });
  await page.locator('#diksoochi').waitFor({ state: 'visible' });
  assert.equal(page.url().includes('pid='), false, 'a matching session attaches the requested PID and removes it from the URL');
  assert.equal(await page.locator('#profile-setup-progress').isHidden(), true, 'session setup does not leave the progress state visible');
  await page.locator('#diksoochi [data-analytics-info]').click();
  assert.equal(await page.locator('#analytics-info-overlay').isVisible(), true, 'anonymous usage details open from the landing footer');
  assert.match(await page.locator('#analytics-info-overlay').innerText(), /Microsoft Clarity/);
  assert.match(await page.locator('#analytics-info-overlay').innerText(), /Google Analytics/);
  await page.locator('#analytics-info-overlay .close-dialog').click();
  await page.locator(`[data-product-id="${chosen.productId}"]`).click();
  await page.locator('#diksoochi').waitFor();
  assert.equal(await page.locator(`[data-product-id="${chosen.productId}"]`).getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator(`#${chosen.experience}-link`).isVisible(), true);
  assert.ok([null, chosen.productId].includes(new URL(page.url()).searchParams.get('product')));
  assert.equal(await page.locator('[data-app-name]').innerText(), 'MyGita', 'product selection must not rename the platform');
  assert.equal(await page.title(), 'MyGita');
  await page.locator('#diksoochi [data-about]').click();
  assert.equal(await page.locator('#about-title').innerText(), 'About MyGita');
  await page.locator('[data-about-close]').click();
  await page.goto(`${base}?view=diksoochi`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator(`[data-product-id="${chosen.productId}"]`).getAttribute('aria-selected'), 'true', 'selected product persists per profile');
  await page.locator(`#${chosen.experience}-link`).click();
  assert.equal(await page.locator('#experience-detail').isVisible(), true, 'the first experience-card click reveals its detail');
  const detailBox = await page.locator('#experience-detail').boundingBox();
  assert.ok(detailBox && detailBox.y < page.viewportSize().height, 'the revealed experience detail is immediately inside the viewport');
  await page.locator('#experience-detail-action').click();
  try { await page.locator('.verse-chant-panels').waitFor(); }
  catch (error) {
    const visible = await page.locator('body > section:not([hidden]), body > main:not([hidden]), #app:not([hidden]), #error-view:not([hidden])').evaluateAll((elements) => elements.map((element) => `${element.id || element.tagName}:${element.textContent.trim().slice(0, 220)}`));
    throw new Error(`Sukta experience did not open: ${visible.join(' | ')}; media error: ${await page.locator('#file-error').textContent()}; runtime errors: ${errors.join(' | ')}`, { cause: error });
  }
  assert.ok([null, chosen.productId].includes(new URL(page.url()).searchParams.get('product')));
  await page.goto(`${base}?product=${encodeURIComponent(chosen.productId)}&play=${encodeURIComponent(chosen.experience)}&collection=${encodeURIComponent(chosen.book)}`, { waitUntil: 'networkidle' });
  await page.locator('.verse-chant-panels').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('product'), chosen.productId);
  assert.ok((await page.locator('#sid-label').innerText()).trim());
  assert.equal(await page.title(), 'MyGita');
  for (const item of cases) {
    const result = { product: item.productId, experience: item.experience, book: item.book, scenario: 'Verse UI', status: 'not exercised' };
    browserResults.push(result);
    try {
      const params = new URLSearchParams({ product: item.productId, play: item.experience, collection: item.book });
      await page.goto(`${base}?${params}`, { waitUntil: 'domcontentloaded' });
      await page.locator('#sid-label').waitFor({ state: 'visible' });
      await page.waitForFunction(() => document.documentElement.dataset.contentHydrating === 'false');
      assert.equal(await page.locator('html').getAttribute('data-content-book'), item.book);
      result.example = (await page.locator('#sid-label').innerText()).trim();
      assert.ok(result.example, 'the player displays a verse identifier');
      assert.ok(await page.locator('#renderer-root').innerText(), 'the player renders verse content');
      result.status = 'pass';
      const dataset = await loadExperienceCase(item, mediaSource);
      const audioResult = { product: item.productId, experience: item.experience, book: item.book, scenario: 'Audio UI', status: 'not exercised' };
      const audioBinding = Object.values(item.config.bindings || {}).some((binding) => binding.contentType === 'audio');
      const audioRow = dataset.rows.find((row) => row.media.primaryAudioUrl || row.media.chantFullSaUrl);
      if (!audioBinding) { audioResult.status = 'not applicable'; audioResult.reason = 'No audio binding'; }
      else if (!audioRow) audioResult.reason = 'No audio example in the current Media';
      else {
        audioResult.example = audioRow.sid;
        browserResults.push(audioResult);
        try {
          params.set('sid', audioRow.sid);
          await page.goto(`${base}?${params}`, { waitUntil: 'domcontentloaded' });
          await page.waitForFunction((sid) => document.querySelector('#sid-label')?.innerText.trim() === sid && document.documentElement.dataset.contentHydrating === 'false', audioRow.sid);
          const actual = await page.locator('#audio').getAttribute('src');
          const source = new URL(audioRow.media.primaryAudioUrl || audioRow.media.chantFullSaUrl);
          const expectedPath = source.protocol === 'file:' ? `/${path.relative(mediaRoot, fileURLToPath(source)).split(path.sep).join('/')}` : source.pathname;
          assert.equal(decodeURIComponent(new URL(actual).pathname), decodeURIComponent(expectedPath), 'player resolves audio from the selected Media item');
          audioResult.status = 'pass';
        } catch (error) { audioResult.status = 'fail'; audioResult.reason = error.message; throw error; }
      }
      if (!browserResults.includes(audioResult)) browserResults.push(audioResult);
    } catch (error) {
      if (result.status !== 'pass') { result.status = 'fail'; result.reason = error.message; }
      throw error;
    } finally {
      if (process.env.MYGITA_REGRESSION_REPORT) {
        const dir = path.resolve(process.env.MYGITA_REGRESSION_REPORT);
        fs.mkdirSync(dir, { recursive: true });
        let revision = null, dirty = null;
        try {
          revision = execFileSync('git', ['-C', mediaRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
          dirty = Boolean(execFileSync('git', ['-C', mediaRoot, 'status', '--porcelain'], { encoding: 'utf8' }).trim());
        } catch { /* An unversioned Media checkout is still usable for browser tests. */ }
        fs.writeFileSync(path.join(dir, 'browser-coverage.json'), JSON.stringify({ revision, dirty, results: browserResults }, null, 2) + '\n');
      }
    }
  }
  await require('./stage-b-history-integration.cjs')({ page, context, base, cases, mediaRoot });
  await page.goto(`${base}docs.html`, { waitUntil: 'networkidle' });
  await page.locator('.docs-article h1').waitFor();
  assert.equal(await page.locator('.docs-article h1').innerText(), 'Welcome to Rachana');
  assert.equal(await page.locator('.docs-brand small').innerText(), 'MyGita design details');
  assert.equal(await page.title(), 'Welcome to Rachana — Rachana');
  assert.equal(assetManifest.precache.some((name) => name === 'docs.html' || name.startsWith('docs/')), false);
  assert.deepEqual(errors, []);
    console.log('PASS: MyGita switches products, opens experiences, and serves browser-only Rachana documentation.');
  } finally {
    await context?.close();
    await browser?.close();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
