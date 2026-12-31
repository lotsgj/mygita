const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { chromium } = require('playwright');
const app = path.resolve(__dirname, '../../../dist/mygita');
const media = path.resolve(process.env.MYGITA_MEDIA_ROOT || path.resolve(__dirname, '../../../../media'));
const mime = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.csv':'text/csv','.svg':'image/svg+xml','.ttf':'font/ttf'};
const server = http.createServer((req,res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/^\/+/, '') || 'index.html';
  const file = path.resolve(app, pathname);
  if (!file.startsWith(app + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
  res.setHeader('content-type', mime[path.extname(file)] || 'application/octet-stream'); fs.createReadStream(file).pipe(res);
});
(async () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(media, 'catalog.json'), 'utf8'));
  const ref = catalog.product_config.schema_version === 2 ? catalog.product_config.product_book_experiences : catalog.product_config.book_experiences;
  const disabled = catalog.product_config.schema_version === 2 ? 'gita-yoga' : 'gita-chant';
  const opening = catalog.product_config.schema_version === 2 ? 'gita-chant' : 'gita-yoga';
  let association = fs.readFileSync(path.join(media, ref.path), 'utf8');
  const before = association;
  association = catalog.product_config.schema_version === 2
    ? association.replace('bhagavad-gita#bhagavad-gita#gita-yoga#true', 'bhagavad-gita#bhagavad-gita#gita-yoga#false')
    : association.replace('bhagavad-gita#gita-chant#player-4#true#', 'bhagavad-gita#gita-chant#player-4#false#');
  assert.notEqual(before, association, 'test Media has an enabled Gita Yoga association');
  ref.hash = crypto.createHash('sha256').update(association).digest('hex');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let browser, context;
  try {
    browser = await chromium.launch({headless:true, ...(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {})});
    context = await browser.newContext({serviceWorkers:'block'}); context.setDefaultTimeout(20000);
    await context.addInitScript(() => { window.__MYGITA_PROFILE_API__ = {
      async getSession(){return {ok:true,profileIds:[]}},
      async getProfile(profileId){return {ok:true,profile:{profileId,fields:{name:'Reader',preferred_language:'English'}}}},
      async verifyProfile(id){return this.getProfile(id)}, async forgetSession(){return {ok:true}},
      async renderVerificationTurnstile(){return {token:async()=>'test',reset(){}}}
    }; });
    let releaseRegistry, enteredRegistry;
    const registryGate = new Promise((resolve) => { releaseRegistry = resolve; });
    const registryEntered = new Promise((resolve) => { enteredRegistry = resolve; });
    await context.route('https://media.gitajyoti.org/**', async (route) => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/+/, '');
      if (rel === 'catalog.json') return route.fulfill({status:200, contentType:'application/json', body:JSON.stringify(catalog)});
      if (rel === ref.path) { enteredRegistry(); await registryGate; return route.fulfill({status:200, contentType:'text/csv', body:association}); }
      const file = path.resolve(media, rel);
      if (!file.startsWith(media + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({status:404});
      return route.fulfill({status:200, contentType:mime[path.extname(file)] || 'application/octet-stream', body:fs.readFileSync(file)});
    });
    const page = await context.newPage(); const errors=[]; page.on('pageerror', (error) => errors.push(error.message));
    const base = `http://127.0.0.1:${server.address().port}/`;
    await page.goto(base, {waitUntil:'domcontentloaded'});
    await page.locator('#profile-attach-id').fill('GJ-0000-0001');
    await page.getByRole('button',{name:'Continue'}).click();
    await registryEntered; await page.locator('#diksoochi').waitFor();
    assert.equal(await page.locator('[data-experience-card]').count(), 0, 'unvalidated Media must not expose bundled experiences');
    releaseRegistry();
    await page.waitForFunction(() => window.__MYGITA_STAGE_A_DIAGNOSTICS__?.status === 'fresh');
    await page.waitForFunction(() => document.querySelector('#book-list')?.textContent.trim().length > 0);
    assert.equal(await page.locator(`#${disabled}-link`).count(), 0, 'disabled experience must be hidden');
    assert.ok(await page.locator(`#${opening}-link`).isVisible());
    await page.goto(`${base}?product=bhagavad-gita&book=bhagavad-gita&play=${disabled}&sid=2.47`, {waitUntil:'domcontentloaded'});
    await page.locator('#error').waitFor();
    assert.match(await page.locator('#error-message').innerText(), /unavailable/i);
    await page.locator('#error-home-button').click(); await page.locator('#diksoochi').waitFor();
    await page.locator(`#${opening}-link`).click(); await page.locator('#experience-detail-action').click();
    await page.locator('#sid-label').waitFor(); const original = page.url();
    await page.keyboard.press('c');
    await page.locator('#chapters-overlay').waitFor({state:'visible'});
    assert.equal(await page.locator('#contents-selectors .contents-pill').count(), 3, 'product, book and experience are pills');
    assert.equal(await page.getByLabel('Product', {exact:true}).isVisible(), true);
    assert.equal(await page.getByLabel('Experience', {exact:true}).isVisible(), true);
    assert.equal(await page.locator('#contents-book-text').isVisible(), true, 'a sole book is a non-interactive pill');
    assert.equal(await page.locator('#contents-book').isHidden(), true, 'a sole book has no dropdown');
    assert.ok(await page.locator('#contents-selectors .contents-pill > .sr-only').count() === 3, 'selector labels remain available to assistive technology');
    assert.ok(await page.locator('#contents-selectors .contents-pill').first().evaluate((node) => parseFloat(getComputedStyle(node).borderTopLeftRadius) >= 20), 'selectors have rounded pill styling');
    await page.locator('#contents-product').selectOption('sukta');
    assert.equal(page.url(), original, 'pending Contents selection does not navigate');
    assert.ok(await page.locator('#contents-open').isVisible());
    await page.keyboard.press('Escape'); assert.equal(page.url(), original);
    await page.setViewportSize({width:390,height:844}); await page.keyboard.press('c');
    const dialogSize = await page.locator('#chapters-overlay .dialog').boundingBox();
    assert.ok(dialogSize.height >= 820, 'mobile Contents uses the available height');
    const pillBounds = await page.locator('#contents-selectors .contents-pill').evaluateAll((items) => items.map((item) => { const rect = item.getBoundingClientRect(); return {left:rect.left,right:rect.right}; }));
    assert.ok(pillBounds.every((item) => item.left >= 0 && item.right <= 390), 'mobile pills fit within the viewport');
    assert.notEqual(await page.locator('#contents-product').evaluate((node) => getComputedStyle(node).backgroundImage), 'none', 'a dropdown pill has a visible indicator');
    await page.keyboard.press('Escape');
    await page.goto(`${base}?play=sukta-chant&sid=1.1`, {waitUntil:'domcontentloaded'});
    const chooseBook = page.getByRole('dialog', {name:'Choose a book'}); await chooseBook.waitFor();
    await chooseBook.locator('[data-book-id="purusha-sukta"]').click();
    await page.waitForFunction(() => document.documentElement.dataset.contentBook === 'purusha-sukta');
    assert.deepEqual(errors, []);
    await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.includes('stage-a-config:')) localStorage.removeItem(key); });
    await context.unroute('https://media.gitajyoti.org/**');
    await context.route(`${base}**`, (route) => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/+/, '') || 'index.html';
      const file = path.resolve(app, rel);
      if (!file.startsWith(app + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({status:404});
      return route.fulfill({status:200, contentType:mime[path.extname(file)] || 'application/octet-stream', body:fs.readFileSync(file)});
    });
    await context.setOffline(true);
    try {
      await page.goto(`${base}?product=bhagavad-gita&view=diksoochi`, {waitUntil:'domcontentloaded'});
      await page.getByText('Connect to the internet to load MyGita content.').waitFor();
      assert.equal(await page.locator('[data-experience-card]').count(), 0);
      assert.ok(await page.getByRole('button', {name:'Try again'}).isVisible());
      await page.goto(`${base}?product=bhagavad-gita&book=bhagavad-gita&play=${opening}`, {waitUntil:'domcontentloaded'});
      await page.getByText('Connect to the internet to load MyGita content.').waitFor();
      assert.equal(await page.locator('#app').isVisible(), false, 'a direct link also requires valid Media configuration');
      await page.goto(base, {waitUntil:'domcontentloaded'});
      await page.getByText('Connect to the internet to load MyGita content.').waitFor();
      assert.equal(await page.locator('#app').isVisible(), false, 'a saved position also requires valid Media configuration');
    } finally { await context.setOffline(false); }
    console.log('Stage B Home visibility, pending Contents and first offline opening passed');
  } finally { await context?.close(); await browser?.close(); await new Promise((resolve) => server.close(resolve)); }
})().catch((error) => { console.error(error); process.exitCode=1; });
