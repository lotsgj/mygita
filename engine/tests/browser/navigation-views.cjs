const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const appRoot = path.resolve(__dirname, '../../../dist/mygita');
const mediaRoot = process.env.MYGITA_MEDIA_ROOT || path.resolve(__dirname, '../../../../media');
const prefix = 'book/bhagavad-gita/experience/gita-sara/';
const files = {
  [`${prefix}views.csv`]: `view_id#order#enabled#type#sequence\nchapters#1#true#chapter#${prefix}sequence.csv\ntattvamasi#2#true#grouped#${prefix}tattvamasi-order.csv\n`,
  [`${prefix}views_en.csv`]: 'view_id#name\nchapters#By chapter\ntattvamasi#Tattvamasi\n',
  [`${prefix}groups.csv`]: 'view_id#group_id#parent_id#chapter\ntattvamasi#part##\ntattvamasi#topic#part#\n',
  [`${prefix}groups_en.csv`]: 'view_id#group_id#name\ntattvamasi#part#Part\ntattvamasi#topic#Topic\n',
  [`${prefix}tattvamasi-order.csv`]: 'position#group_id#sid#role\n1#topic#2.7#anchor\n2#topic#1.1#power\n'
};
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.csv': 'text/csv', '.json': 'application/json', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const relative = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/^\/+/, '') || 'index.html';
  const file = path.resolve(appRoot, relative);
  if (!file.startsWith(appRoot + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
  res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});

(async () => {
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
    await context.route('https://media.gitajyoti.org/**', (route) => {
      const relative = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/+/, '');
      let body = files[relative];
      if (relative === 'book/bhagavad-gita/manifest.json') {
        const manifest = JSON.parse(fs.readFileSync(path.join(mediaRoot, relative), 'utf8'));
        const experience = manifest.experiences.find((entry) => entry.id === 'gita-sara');
        experience.navigation = { views: `${prefix}views.csv`, view_names: { en: `${prefix}views_en.csv` }, groups: `${prefix}groups.csv`, group_names: { en: `${prefix}groups_en.csv` } };
        for (const file of Object.keys(files)) manifest.files.push({ path: file, hash: 'a'.repeat(64) });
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
    const url = `http://127.0.0.1:${server.address().port}/player.html?play=gita-sara&sid=1.1`;
    await page.goto(url);
    await page.locator('#profile-attach-id').fill('GJ-0000-0001');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.locator('#profile-setup').waitFor({ state: 'hidden' });
    await page.goto(url);
    try { await page.locator('#sid-label').waitFor({ state: 'visible' }); }
    catch (error) { throw new Error(`Player did not open: ${await page.locator('body').innerText()}; errors: ${errors.join('; ')}`, { cause: error }); }
    assert.equal(await page.locator('#sid-label').innerText(), '1.1');
    await page.locator('#chapter-trigger').click();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.locator('#navigation-view-select').focus();
    assert.equal(await page.locator('#navigation-view-select').evaluate((select) => select.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))), true, 'player keyboard shortcuts do not intercept the selector');
    await page.locator('#navigation-view-select').selectOption('tattvamasi');
    assert.equal(await page.locator('#sid-label').innerText(), '1.1');
    assert.equal(await page.locator('#position-label').innerText(), '2 / 2');
    assert.equal(await page.locator('#chapter-title').innerText(), 'Topic');
    assert.equal(await page.locator('.navigation-group-heading').innerText(), 'Part');
    assert.equal(await page.locator('.navigation-group-button').count(), 1);
    await page.locator('.navigation-group-button').last().click();
    assert.equal(await page.locator('#sid-label').innerText(), '2.7');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#sid-label').innerText(), '1.1');
    await page.reload();
    await page.locator('#sid-label').waitFor({ state: 'visible' });
    await page.locator('#chapter-trigger').click();
    assert.equal(await page.locator('#navigation-view-select').inputValue(), 'tattvamasi');
    await page.locator('#chapters-overlay .close-dialog').click();
    await page.keyboard.press('g');
    await page.locator('#goto-input').fill('2.47');
    await page.locator('#goto-form').evaluate((form) => form.requestSubmit());
    assert.equal(await page.locator('#sid-label').innerText(), '2.47');
    await page.locator('#chapter-trigger').click();
    assert.equal(await page.locator('#navigation-view-select').inputValue(), 'chapters');
    await page.locator('#navigation-view-select').selectOption('tattvamasi');
    assert.equal(await page.locator('#sid-label').innerText(), '2.7');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.locator('.navigation-group-button').count(), 1);
    await page.locator('#chapters-overlay .close-dialog').click();
    files[`${prefix}tattvamasi-order.csv`] = files[`${prefix}tattvamasi-order.csv`].replace('2.7', '99.99');
    await page.goto(url);
    await page.locator('#sid-label').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#sid-label').innerText(), '1.1');
    await page.locator('#chapter-trigger').click();
    assert.equal(await page.locator('#navigation-view-label').isHidden(), true, 'invalid optional views fall back to chapters');
    assert.deepEqual(errors, []);
    console.log('PASS: navigation view selection, hierarchy, order and persistence');
  } finally {
    await context?.close(); await browser?.close();
    server.closeAllConnections?.(); await new Promise((resolve) => server.close(resolve));
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
