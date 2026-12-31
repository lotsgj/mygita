const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { resolveMediaRoot } = require('./media-root.cjs');
const root = path.resolve(__dirname, '../../../dist/mygita');
const mediaRoot = resolveMediaRoot(process.env.MYGITA_MEDIA_ROOT, path.resolve(__dirname, '../../../../media'));
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.csv': 'text/csv', '.json': 'application/json', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const relative = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/^\/+/, '') || 'index.html';
  const file = path.resolve(root, relative);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
  res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
(async () => {
  const { discoverExperiences } = await import('../../scripts/regression-index.mjs');
  const cases = await discoverExperiences();
  const candidate = cases[0];
  assert.ok(candidate, 'a configured product experience is required');
  const appRoot = path.resolve(__dirname, '../../..');
  const distribution = JSON.parse(fs.readFileSync(path.join(appRoot, 'products', candidate.product, 'data/distribution.json'), 'utf8'));
  const catalog = JSON.parse(fs.readFileSync(path.join(mediaRoot, 'catalog.json'), 'utf8'));
  const book = candidate.book; const experience = candidate.experience;
  const summary = distribution.experiences.find((item) => item.id === experience);
  const catalogBook = catalog.books.find((item) => item.book_id === book);
  const manifestPath = catalogBook.manifest;
  const bookManifest = JSON.parse(fs.readFileSync(path.join(mediaRoot, manifestPath), 'utf8'));
  const configurationTexts = new Map();
  for (const item of cases.filter((entry) => entry.book === book)) {
    const itemDistribution = JSON.parse(fs.readFileSync(path.join(appRoot, 'products', item.product, 'data/distribution.json'), 'utf8'));
    const itemSummary = itemDistribution.experiences.find((entry) => entry.id === item.experience);
    const { title, renderer, verseCollections, collectionResources, ...itemBase } = item.config;
    const presentation = Object.fromEntries(['textAlignment', 'panels'].filter((key) => itemSummary[key] !== undefined).map((key) => [key, itemSummary[key]]));
    const config = { ...itemBase, verseCollection: verseCollections?.includes(book) ? book : itemBase.verseCollection, resources: { ...(itemBase.resources || {}), ...(collectionResources?.[book] || {}) }, ...(Object.keys(presentation).length ? { presentation } : {}) };
    const configPath = `book/${book}/experience/${item.experience}/configuration.json`; const text = JSON.stringify(config);
    configurationTexts.set(configPath, text);
    bookManifest.experiences.find((entry) => entry.id === item.experience).configuration = configPath;
    bookManifest.files = bookManifest.files.filter((entry) => entry.path !== configPath);
    bookManifest.files.push({ path: configPath, hash: hash(text) });
  }
  const configurationPath = `book/${book}/experience/${experience}/configuration.json`;
  const manifestText = JSON.stringify(bookManifest); catalogBook.manifest_hash = hash(manifestText);
  const registryRows = fs.readFileSync(path.join(appRoot, 'products/collection.csv'), 'utf8').trim().split(/\r?\n/).slice(1).map((line) => { const [id, folder, enabled, order] = line.split('#'); return { id, folder, enabled, order }; }).filter((row) => row.enabled === 'true');
  const productRows = []; const links = []; const experienceRows = []; const bookNames = new Set();
  for (const product of registryRows) {
    const dist = JSON.parse(fs.readFileSync(path.join(appRoot, 'products', product.folder, 'data/distribution.json'), 'utf8'));
    const selectedBook = (id) => { const entry = dist.experiences.find((item) => item.id === id); return entry?.bookId || entry?.bookIds?.[0] || ''; };
    productRows.push(`${product.id}#true#${product.order}#${dist.languages.source}#${dist.languages.defaultContent}#${dist.languages.content.join(',')}#${selectedBook(dist.defaultExperience)}#${dist.defaultExperience}#${selectedBook(dist.journeyExperience)}#${dist.journeyExperience}`);
    for (const item of dist.experiences) for (const id of item.bookIds?.length ? item.bookIds : [item.bookId].filter(Boolean)) {
      if (!links.some((entry) => entry.product === product.id && entry.book === id)) links.push({ product: product.id, book: id, order: links.filter((entry) => entry.product === product.id).length + 1 });
      bookNames.add(id);
      if (!experienceRows.some((entry) => entry.book === id && entry.id === item.id)) experienceRows.push({ book: id, id: item.id, template: item.renderer, order: experienceRows.filter((entry) => entry.book === id).length + 1 });
    }
  }
  const entries = {
    products: ['registry/products.csv', `product_id#enabled#order#source_language#default_content_language#content_languages#default_book_id#default_experience_id#journey_book_id#journey_experience_id\n${productRows.join('\n')}\n`],
    product_books: ['registry/product-books.csv', `product_id#book_id#enabled#order\n${links.map((item) => `${item.product}#${item.book}#true#${item.order}`).join('\n')}\n`],
    book_experiences: ['registry/book-experiences.csv', `book_id#experience_id#template_id#enabled#order\n${experienceRows.map((item) => `${item.book}#${item.id}#${item.template}#true#${item.order}`).join('\n')}\n`],
    product_names: ['registry/products_en.csv', `product_id#name#short_name#description\n${registryRows.map((item) => `${item.id}#Different staged name##`).join('\n')}\n`],
    book_names: ['registry/books_en.csv', `book_id#name#short_name#description\n${[...bookNames].map((id) => `${id}#Book##`).join('\n')}\n`],
    experience_names: ['registry/experiences_en.csv', `book_id#experience_id#name#kicker#note#description#features\n${experienceRows.map((item) => `${item.book}#${item.id}#Experience####`).join('\n')}\n`]
  };
  catalog.product_config = { schema_version: 1 };
  const files = new Map();
  for (const [key, [file, text]] of Object.entries(entries)) {
    files.set(file, text); const ref = { path: file, hash: hash(text) };
    catalog.product_config[key] = key.endsWith('_names') ? { en: ref } : ref;
  }
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let browser; let context;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
    context = await browser.newContext({ serviceWorkers: 'block' }); context.setDefaultTimeout(20000);
    await context.addInitScript(() => { window.__MYGITA_PROFILE_API__ = {
      async getSession() { return { ok: true, profileIds: [] }; },
      async getProfile(profileId) { return { ok: true, profile: { profileId, fields: { name: 'Stage A test', preferred_language: 'English' } } }; },
      async verifyProfile(profileId) { return this.getProfile(profileId); },
      async renderVerificationTurnstile() { return { token: async () => 'test', reset() {} }; }
    }; });
    let release; const gate = new Promise((resolve) => { release = resolve; }); let first = true; let corrupt = false; let corruptConfig = false; let corruptManifest = false; let manifestRequests = 0; let markSeen; const seen = new Promise((resolve) => { markSeen = resolve; });
    await context.route('https://media.gitajyoti.org/**', async (route) => {
      const relative = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/+/, '');
      if (relative === 'catalog.json') return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: JSON.stringify(catalog) });
      if (relative === manifestPath) { manifestRequests++; return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }, contentType: 'application/json', body: corruptManifest ? '{}' : manifestText }); }
      if (configurationTexts.has(relative)) return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }, contentType: 'application/json', body: corruptConfig && relative === configurationPath ? '{}' : configurationTexts.get(relative) });
      if (files.has(relative)) {
        if (first) { markSeen(); await gate; first = false; }
        const text = corrupt && relative === entries.product_names[0] ? 'corrupt' : files.get(relative);
        return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }, contentType: 'text/csv', body: text });
      }
      const file = path.resolve(mediaRoot, relative);
      if (!file.startsWith(mediaRoot + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, body: 'Not found' });
      return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }, contentType: mime[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
    });
    const page = await context.newPage(); const errors = []; page.on('pageerror', (error) => errors.push(error.message));
    const base = `http://127.0.0.1:${server.address().port}/`;
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.locator('#profile-attach-id').fill('GJ-0000-0001');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.locator('#diksoochi').waitFor({ state: 'visible' });
    await seen;
    assert.equal(await page.locator('#diksoochi').isVisible(), true, 'Home is interactive before registry files finish');
    assert.equal(manifestRequests, 0, 'Home does not request book manifests');
    assert.equal(await page.locator('[data-experience-card]').count(), 0, 'unvalidated Media does not expose experience cards');
    release();
    await page.waitForFunction(() => window.__MYGITA_STAGE_A_DIAGNOSTICS__?.status === 'fresh');
    await page.waitForFunction((id) => document.querySelector(`[data-product-id="${id}"]`)?.textContent === 'Different staged name', candidate.productId);
    await page.locator(`[data-product-id="${candidate.productId}"]`).click();
    await page.locator(`#${candidate.experience}-link`).click();
    await page.locator('#experience-detail-action').click();
    await page.locator('#sid-label').waitFor({ state: 'visible' });
    const verse = await page.locator('#sid-label').innerText();
    assert.ok(verse, 'the first verse opens after registry validation');
    await page.waitForFunction((id) => window.__MYGITA_STAGE_A_DIAGNOSTICS__?.checkedBooks?.includes(id), book);
    assert.deepEqual(await page.evaluate(() => window.__MYGITA_STAGE_A_DIAGNOSTICS__.parity), []);
    assert.equal(manifestRequests, 1, 'the opened book manifest is fetched once');
    assert.equal(await page.locator('#sid-label').innerText(), verse, 'background validation does not change the verse');
    await page.keyboard.press('a');
    await page.locator('#diksoochi').waitFor({ state: 'visible' });
    assert.equal(await page.locator(`[data-product-id="${candidate.productId}"]`).innerText(), 'Different staged name', 'Home uses the validated Media name');
    corrupt = true;
    await page.goto(`${base}?view=diksoochi`, { waitUntil: 'domcontentloaded' });
    await page.locator('#diksoochi').waitFor({ state: 'visible' });
    await page.waitForFunction(() => window.__MYGITA_STAGE_A_DIAGNOSTICS__?.status === 'cached');
    assert.equal(await page.locator(`[data-product-id="${candidate.productId}"]`).innerText(), 'Different staged name', 'bad metadata keeps the last validated Media name');
    corrupt = false;
    assert.deepEqual(errors, []);
    const filePage = await context.newPage();
    const fileErrors = []; filePage.on('pageerror', (error) => fileErrors.push(error.message));
    await filePage.goto(pathToFileURL(path.join(appRoot, 'index.html')).href, { waitUntil: 'domcontentloaded' });
    await filePage.locator('#profile-attach-id').fill('GJ-0000-0002');
    await filePage.getByRole('button', { name: 'Continue' }).click();
    const virtualFiles = new Map([
      ['catalog.json', JSON.stringify(catalog)],
      [manifestPath, manifestText], ...configurationTexts.entries(), ...files.entries()
    ]);
    const inventoryPath = catalog.mounts[0].inventories[0].path;
    const inventory = JSON.parse(fs.readFileSync(path.join(mediaRoot, inventoryPath), 'utf8'));
    for (const entry of inventory.files) {
      if (virtualFiles.has(entry.path)) continue;
      const file = path.join(mediaRoot, entry.path);
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) continue;
      virtualFiles.set(entry.path, /\.(?:csv|json)$/i.test(entry.path) ? fs.readFileSync(file, 'utf8') : '');
    }
    const payload = [...virtualFiles];
    await filePage.locator('#home-collections-input').evaluate((input, entries) => {
      const selected = entries.map(([relative, text]) => {
        const file = new File([text], relative.split('/').at(-1), { type: 'text/plain' });
        Object.defineProperty(file, 'webkitRelativePath', { value: `media/${relative}` });
        return file;
      });
      Object.defineProperty(input, 'files', { configurable: true, value: selected });
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, payload);
    await filePage.locator('#diksoochi').waitFor({ state: 'visible' });
    try { await filePage.waitForFunction(() => window.__MYGITA_STAGE_A_DIAGNOSTICS__?.status === 'fresh'); }
    catch (error) { throw new Error(`File-mode Stage A did not load: ${await filePage.locator('#home-collections-error').textContent()}; diagnostic: ${JSON.stringify(await filePage.evaluate(() => window.__MYGITA_STAGE_A_DIAGNOSTICS__))}; page errors: ${fileErrors.join('; ')}`, { cause: error }); }
    assert.equal(await filePage.locator(`[data-product-id="${candidate.productId}"]`).innerText(), 'Different staged name', 'file-mode Home uses validated Media names');
    assert.deepEqual(fileErrors, []);
    await filePage.close();
    console.log('PASS: Stage A background registry load, cached fallback and file mode');
  } finally { await context?.close(); await browser?.close(); if (server.listening) await new Promise((resolve) => server.close(resolve)); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
