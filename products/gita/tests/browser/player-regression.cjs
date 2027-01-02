const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL, fileURLToPath } = require('node:url');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const gitaVisibility = require('../../../../engine/tests/browser/gita-visibility.cjs');
const { resolveMediaRoot } = require('../../../../engine/tests/browser/media-root.cjs');

const root = path.resolve(__dirname, '../..');
const productsRoot = path.resolve(root, '..');
const mediaRoot = resolveMediaRoot(process.env.MYGITA_MEDIA_ROOT, path.resolve(root, '../../../media'));
const dist = path.resolve(root, '../../dist/mygita');
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PRIMARY_PID = 'GJ-0000-0001';
const MOBILE_PID = 'GJ-0000-0003';
const FILE_PID = 'GJ-0000-0004';
const mime = {
  '.css': 'text/css', '.csv': 'text/csv; charset=utf-8', '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.mp3': 'audio/mpeg',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json'
};

function staticServer() {
  return http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.resolve(dist, relative);
    if (!file.startsWith(dist + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      response.writeHead(404).end('Not found');
      return;
    }
    const body = fs.readFileSync(file);
    response.writeHead(200, {
      'Content-Type': mime[path.extname(file)] || 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-store'
    });
    response.end(body);
  });
}

async function closeServer(server) {
  if (!server.listening) return;
  server.closeIdleConnections?.();
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
}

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

function silentWav(durationSeconds = 1, sampleRate = 8000) {
  const sampleCount = durationSeconds * sampleRate;
  const dataBytes = sampleCount * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);
  return buffer;
}

async function createProfile(page, name = 'Regression Profile', { expectHome = true, pid: requestedPid = '' } = {}) {
  await page.locator('#profile-setup').waitFor({ state: 'visible' });
  await page.locator('#profile-attach-section').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#experience-language-preferences').isHidden(), true, 'experience panel languages must not appear during first-time profile setup');
  const pid = requestedPid || (name === 'Second Regression' ? 'GJ-0000-0002' : name === 'Mobile Regression' ? MOBILE_PID : name === 'File Regression' ? FILE_PID : PRIMARY_PID);
  await page.evaluate(([id, displayName]) => { window.__MYGITA_TEST_PROFILE_NAMES[id] = displayName; }, [pid, name]);
  await page.locator('#profile-attach-id').fill(pid);
  await page.getByRole('button', { name: 'Continue' }).click();
  if (expectHome) await page.getByRole('heading', { name: 'Home', exact: true }).waitFor();
  else await page.locator('#profile-setup').waitFor({ state: 'hidden' });
}

async function assertYogaTopColumnsDoNotOverlap(page) {
  const boxes = await page.locator('[data-role="shloka"], [data-role$="-transliteration"]').evaluateAll((elements) =>
    elements.map((element) => {
      const box = element.getBoundingClientRect();
      return { role: element.dataset.role, left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    }).sort((left, right) => left.left - right.left)
  );
  assert.equal(boxes.length, 3);
  assert.ok(boxes[0].right <= boxes[1].left + 1, `${boxes[0].role} overlaps ${boxes[1].role}`);
  assert.ok(boxes[1].right <= boxes[2].left + 1, `${boxes[1].role} overlaps ${boxes[2].role}`);
  assert.ok(boxes.every((box) => box.top < box.bottom), 'all top-row fields must have visible geometry');
}

async function assertChantSourceLines(page, expectedCount) {
  const results = await page.locator('.verse-chant-text').evaluateAll((texts) => texts.map((text) => ({
    language: text.lang,
    sourceLines: text.querySelectorAll('.verse-chant-line').length,
    visualLines: Array.from(text.querySelectorAll('.verse-chant-line')).map((line) => {
      const range = document.createRange();
      range.selectNodeContents(line);
      return range.getClientRects().length;
    }),
    wrapped: text.dataset.wrapped,
    fontSize: Number.parseFloat(getComputedStyle(text).fontSize),
    fitCap: Number.parseFloat(text.dataset.fitCap),
    textAlign: getComputedStyle(text).textAlign,
    wordBreak: getComputedStyle(text.querySelector('.verse-chant-line')).wordBreak,
    overflowWrap: getComputedStyle(text.querySelector('.verse-chant-line')).overflowWrap
  })));
  assert.equal(results.length, 3);
  results.forEach((result) => {
    assert.equal(result.sourceLines, expectedCount, `${result.language} must preserve its ${expectedCount} source lines`);
    if (result.wrapped === 'false') assert.deepEqual(result.visualLines, Array(expectedCount).fill(1), `${result.language} unwrapped source lines must remain single lines`);
    else console.log(`NOT EXERCISED: ${result.language} selected verse uses fallback wrapping`);
    assert.ok(result.fontSize <= result.fitCap * 1.05 + 1, `${result.language} must respect the typical-verse size cap`);
    assert.equal(result.textAlign, 'center', `${result.language} Gita Chant text must be centred`);
    assert.equal(result.wordBreak, 'normal');
    assert.equal(result.overflowWrap, 'normal');
  });
}

async function checkSaraSwipes(page, base, rows) {
  const open = async (row) => {
    await page.goto(`${base}/player.html?play=gita-sara&sid=${encodeURIComponent(row.sid)}&lang=en&pid=${MOBILE_PID}`, { waitUntil: 'domcontentloaded' });
    await page.locator('.gita-sara-layout').waitFor();
    assert.equal(await page.locator('#sid-label').innerText(), row.sid);
  };
  const gesture = async (target, dx, dy = 0) => {
    await target.evaluate((element, [x, y]) => {
      const touch = (clientX, clientY) => new Touch({ identifier: 1, target: element, clientX, clientY });
      element.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [touch(190, 300)] }));
      element.dispatchEvent(new TouchEvent('touchend', { bubbles: true, changedTouches: [touch(190 + x, 300 + y)] }));
    }, [dx, dy]);
  };
  const panel = (name) => page.locator(`[data-sara-panel="${name}"]`);
  const sid = page.locator('#sid-label');
  const viewport = async () => page.evaluate(() => {
    const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
    const header = rect('.topbar');
    const content = rect('#renderer-root');
    const controls = rect('.controlbar');
    return {
      header: header.top, controls: controls.top,
      contained: scrollY === 0 && header.top >= 0 && header.bottom <= content.top &&
        content.bottom <= controls.top && controls.bottom <= innerHeight
    };
  });
  await open(rows[0]);
  const initial = await viewport();
  assert.ok(initial.contained, 'only the content area should scroll between the menu and controls');
  await gesture(panel('media'), 120);
  assert.equal(await sid.innerText(), rows[0].sid, 'previous stops at the first verse');
  await gesture(panel('text'), 10, -150);
  await gesture(page.locator('[data-media-action="next"]'), -120);
  assert.equal(await sid.innerText(), rows[0].sid, 'vertical gestures and controls do not navigate');
  for (const visible of [false, true]) {
    if (visible) await page.keyboard.press('q');
    await panel('questions').waitFor({ state: visible ? 'visible' : 'hidden' });
    for (const name of visible ? ['media', 'text', 'questions'] : ['media', 'text']) {
      const target = panel(name);
      await target.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
      for (const [dx, expected] of [[-120, rows[1]], [120, rows[0]]]) {
        await gesture(target, dx);
        assert.equal(await sid.innerText(), expected.sid);
        const aligned = await target.evaluate(async (el) => {
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const box = el.getBoundingClientRect();
          const root = el.closest('#renderer-root');
          const frame = root.getBoundingClientRect();
          const atEnd = root.scrollTop + root.clientHeight >= root.scrollHeight - 1;
          return Math.abs(box.top - frame.top) <= 1 ||
            (atEnd && box.top > frame.top && box.bottom <= frame.bottom + 1);
        });
        assert.deepEqual(await viewport(), initial, `fixed controls after swiping on ${name}`);
        assert.ok(aligned, `${name} stays in view after swiping to ${expected.sid}`);
        assert.equal(await panel('questions').isVisible(), visible);
      }
    }
  }
  await page.keyboard.press('q');
  await panel('questions').waitFor({ state: 'hidden' });
  const longest = rows.reduce((a, b) => a.source.shloka.length > b.source.shloka.length ? a : b);
  await open(longest);
  await page.setViewportSize({ width: 844, height: 390 });
  const landscape = await viewport();
  assert.ok(landscape.contained);
  await page.locator('#menu-button').tap();
  const menu = page.locator('#top-menu');
  await menu.waitFor();
  const menuBox = await menu.boundingBox();
  assert.ok(menuBox.y + menuBox.height <= landscape.controls, 'open menu fits above the playback bar');
  await menu.locator('button:visible').last().scrollIntoViewIfNeeded();
  assert.deepEqual(await viewport(), landscape);
  await page.locator('#menu-button').tap();
  const reachedEnd = await page.locator('#renderer-root').evaluate((root) => {
    root.scrollTop = root.scrollHeight;
    const text = root.querySelector('[data-sara-panel="text"]');
    return root.scrollTop > 0 && text.scrollHeight <= text.clientHeight + 1 &&
      text.getBoundingClientRect().bottom <= root.getBoundingClientRect().bottom + 1;
  });
  assert.ok(reachedEnd, 'long text remains readable to the end in landscape');
  assert.deepEqual(await viewport(), landscape);
  await page.setViewportSize({ width: 390, height: 844 });
  await open(rows.at(-1));
  await gesture(panel('media'), -120);
  assert.equal(await sid.innerText(), rows.at(-1).sid, 'next stops at the last verse');
}

async function run() {
  const reportDir = process.env.MYGITA_REGRESSION_REPORT && path.resolve(process.env.MYGITA_REGRESSION_REPORT);
  if (reportDir) fs.rmSync(path.join(reportDir, 'gita-browser-coverage.json'), { force: true });
  const { discoverExperiences, RegressionMediaSource, loadExperienceCase } = await import('../../../../engine/scripts/regression-index.mjs');
  const cases = await discoverExperiences();
  const mediaSource = new RegressionMediaSource(mediaRoot);
  const { visible } = gitaVisibility((file) => fs.readFileSync(path.join(mediaRoot, file), 'utf8'));
  const yogaEnabled = visible.includes('gita-yoga');
  const saraCase = cases.find((item) => item.experience === 'gita-sara');
  const chantCase = cases.find((item) => item.experience === 'gita-chant');
  if (!saraCase || !chantCase || !cases.some((item) => item.experience === 'gita-700') || !cases.some((item) => item.experience === 'gita-yoga')) {
    console.log('NOT EXERCISED: the configured experiences needed for this renderer regression are not all enabled');
    return;
  }
  const bookManifest = await mediaSource.loadBook(saraCase.book);
  const chapterCount = (await mediaSource.readText(bookManifest.chapters.structural)).trim().split(/\r?\n/).length - 1;
  const saraRows = (await loadExperienceCase(saraCase, mediaSource)).rows;
  const playerRows = (await loadExperienceCase(cases.find((item) => item.experience === 'gita-700'), mediaSource)).rows;
  const chantRows = (await loadExperienceCase(chantCase, mediaSource)).rows;
  const yogaRows = (await loadExperienceCase(cases.find((item) => item.experience === 'gita-yoga'), mediaSource)).rows;
  const primaryIndex = playerRows.findIndex((row, index) => row.media.primaryAudioUrl && playerRows[index + 1]?.media.primaryAudioUrl && row.languages.en?.meaning && row.languages.kn?.meaning && row.source.shloka);
  if (primaryIndex < 0) { console.log('NOT EXERCISED: no adjacent verses have audio and translations'); return; }
  const primaryRow = playerRows[primaryIndex], nextRow = playerRows[primaryIndex + 1];
  const secondaryRow = playerRows.slice(primaryIndex + 1).find((row) => row.cid !== primaryRow.cid && row.languages.en?.meaning && row.source.shloka);
  if (!secondaryRow) { console.log('NOT EXERCISED: no journey example spans two chapters'); return; }
  const shortChants = chantRows.filter((row) => [row.source.shloka, row.languages.en?.transliteration, row.languages.kn?.transliteration].every((text) => typeof text === 'string' && text.trim().split('\n').length === 4)).sort((a, b) => {
    const longest = (row) => Math.max(...[row.source.shloka, row.languages.en.transliteration, row.languages.kn.transliteration].flatMap((text) => text.trim().split('\n').map((line) => line.length)));
    return longest(a) - longest(b);
  }).slice(0, 2);
  const longChant = [...chantRows].sort((a, b) => (b.source.shloka?.length || 0) - (a.source.shloka?.length || 0))[0];
  const referenceRows = saraRows.filter((row) => /^\([^\n]+\)\s*\n\S/m.test(row.source.shloka || '') && [playerRows, chantRows, yogaRows].every((rows) => rows.some((item) => item.sid === row.sid))).slice(0, 4);
  const detailedSara = saraRows.find((row) => row.media.items?.[0]?.mediaType === 'google_deck' && row.media.decks?.length && row.contemplation?.lines?.length >= 2 && row.contemplation.lines.every((line) => line.localized.en) && row.media.primaryAudioUrl);
  const deckSara = saraRows.find((row) => row.media.items?.[0]?.mediaType === 'google_deck' && row.media.decks?.length);
  const questionsSara = saraRows.find((row) => row.contemplation?.lines?.length >= 2 && row.contemplation.lines.every((line) => line.localized.en));
  const illustratedSara = saraRows.find((row) => row.media.items?.[0]?.mediaType === 'image' && !row.media.items[0].isFallback);
  const silentIllustration = saraRows.find((row) => row.media.items?.[0]?.mediaType === 'image' && !row.media.items[0].isFallback && !row.media.primaryAudioUrl);
  const saraExample = detailedSara || saraRows[0];
  const yogaWithoutAudio = yogaRows.find((row) => !row.media.primaryAudioUrl && !row.media.chantFullSaUrl);
  const yogaWithAudio = yogaRows.find((row) => row.media.primaryAudioUrl || row.media.chantFullSaUrl);
  const coverageResults = [];
  const coverageIdentity = { product: saraCase.productId, experience: saraCase.experience, book: saraCase.book };
  let activeScenario = null;
  const beginScenario = (scenario, row, item = saraCase) => {
    const identity = item === saraCase ? coverageIdentity : { product: item.productId, experience: item.experience, book: item.book };
    activeScenario = { ...identity, scenario, status: 'not exercised', ...(row ? { example: row.sid } : { reason: 'No matching Media example' }) };
    coverageResults.push(activeScenario);
  };
  const passScenario = () => { if (activeScenario) activeScenario.status = 'pass'; activeScenario = null; };
  const server = staticServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const launchOptions = { headless: true };
  if (fs.existsSync(chromePath)) launchOptions.executablePath = chromePath;
  const browser = await chromium.launch(launchOptions);
  const routeLocalMedia = async (targetContext) => targetContext.route('https://media.gitajyoti.org/**', (route) => {
    const url = new URL(route.request().url());
    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = path.resolve(mediaRoot, relative);
    if (!file.startsWith(mediaRoot + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, body: 'Not found' });
    return route.fulfill({
      status: 200,
      contentType: mime[path.extname(file)] || 'application/octet-stream',
      headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' },
      body: fs.readFileSync(file)
    });
  });
  const context = await browser.newContext({ acceptDownloads: true });
  context.setDefaultTimeout(15000);
  context.setDefaultNavigationTimeout(20000);
  let mockedAudioRequests = 0;
  const audioFixture = silentWav();
  await routeLocalMedia(context);
  await stubExternalAnalytics(context);
  await context.route('https://media.gitajyoti.org/audio/**', (route) => {
    mockedAudioRequests += 1;
    return route.fulfill({
      status: 200,
      contentType: 'audio/wav',
      headers: { 'Access-Control-Allow-Origin': '*', 'Accept-Ranges': 'bytes' },
      body: audioFixture
    });
  });
  await context.route('https://docs.google.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: '<!doctype html><title>Google deck fixture</title>'
  }));
  const page = await context.newPage();
  await page.addInitScript(({ baseUrl }) => {
    window.__MYGITA_TEST_PROFILE_NAMES = {};
    window.__MYGITA_PROFILE_API__ = {
      async getSession() { return { ok: true, profileIds: [] }; },
      async getProfile(profileId) { return { ok: true, profile: { profileId, fields: { name: window.__MYGITA_TEST_PROFILE_NAMES[profileId] || profileId, preferred_language: 'English' } } }; },
      async verifyProfile(profileId) { return this.getProfile(profileId); },
      async forgetSession() { return { ok: true }; },
      async renderVerificationTurnstile() { return { token: async () => 'test-token', reset() {} }; }
    };
    const writes = {};
    window.__workspaceWrites = writes;
    const directory = (prefix = '') => ({
      kind: 'directory',
      name: prefix.split('/').filter(Boolean).at(-1) || 'data',
      async getDirectoryHandle(name) { return directory(prefix + name + '/'); },
      async getFileHandle(name) {
        const relative = prefix + name;
        return {
          kind: 'file',
          name,
          async getFile() {
            if (Object.hasOwn(writes, relative)) return new File([writes[relative]], name);
            const response = await fetch(baseUrl + '/data/' + relative);
            if (!response.ok) throw new Error('Missing workspace file: ' + relative);
            return new File([await response.blob()], name);
          },
          async createWritable() {
            let value = '';
            return {
              async write(next) { value = String(next); },
              async close() { writes[relative] = value; }
            };
          }
        };
      },
      async queryPermission() { return 'granted'; },
      async requestPermission() { return 'granted'; }
    });
    window.showDirectoryPicker = async () => directory();
  }, { baseUrl: base });
  const errors = [];
  const missingIllustrationResponses = [];
  const notFoundResponses = [];
  const missingResourceMessages = [];
  page.on('pageerror', (error) => errors.push(error.stack || error.message));
  page.on('response', (response) => {
    if (response.status() === 404) notFoundResponses.push(response.url());
    if (response.status() === 404 && /\/data\/collections\/images\/gita-sara-illustrations\/[^/]+-\d+\.webp(?:\?|$)/.test(response.url())) {
      missingIllustrationResponses.push(response.url());
    }
  });
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    if (message.text().startsWith('Failed to load resource: the server responded with a status of 404')) missingResourceMessages.push(message.text());
    else {
      const location = message.location();
      errors.push(`${message.text()}${location.url ? ` (${location.url}:${location.lineNumber}:${location.columnNumber})` : ''}`);
    }
  });

  try {
    await page.goto(`${base}/player.html?play=gita-700&sid=${encodeURIComponent(primaryRow.sid)}&lang=kn`, { waitUntil: 'networkidle' });
    assert.equal(await page.getByLabel('Profile ID', { exact: true }).inputValue(), '', 'first profile must request an existing Profile ID');
    await createProfile(page, 'Regression Profile', { expectHome: false });
    await page.locator('#sid-label').waitFor({ state: 'visible' });
    assert.equal((await page.locator('#sid-label').innerText()).trim(), primaryRow.sid, 'a first-time profile retains its requested verse link');
    await page.keyboard.press('a');
    await page.getByRole('heading', { name: 'Home', exact: true }).waitFor();
    assert.equal(await page.locator('.diksoochi-dimension').count(), 0);
    assert.equal(await page.locator('#diksoochi-journey-empty').innerText(), 'Your journey details will be updated here.');
    assert.equal(await page.locator('#diksoochi-know-summary').isHidden(), true);
    assert.equal(await page.getByRole('heading', { name: 'Your journey', exact: true }).isVisible(), true);
    assert.equal(await page.locator('.diksoochi-flute').isVisible(), true);
    assert.equal(await page.locator('.diksoochi-flute img').evaluate((image) => getComputedStyle(image).animationIterationCount), 'infinite');
    assert.equal(await page.getByText('A personal compass, not a test.').count(), 0);
    const landingOrder = await page.evaluate(() => ['.diksoochi-journey-group', '.diksoochi-experiences'].map((selector) => document.querySelector(selector).getBoundingClientRect().top));
    assert.ok(landingOrder[0] < landingOrder[1], 'Your Journey must appear before Choose an Experience');
    assert.equal(await page.getByText('Come back to what matters', { exact: true }).count(), 0);
    assert.equal(await page.getByText('Choose your way in', { exact: true }).count(), 0);
    if (!yogaEnabled) assert.equal(await page.locator('#gita-yoga-link').count(), 0, 'disabled Yoga is absent from Home');
    const experienceOrder = await page.locator('.diksoochi-experiences .experience-link').evaluateAll((links) => links.map((link) => link.id));
    assert.deepEqual(experienceOrder, visible.map((id) => `${id}-link`), 'the chooser must preserve the configured experience order');
    await page.locator('#gita-chant-link').click();
    assert.equal(await page.locator('#experience-detail-title').innerText(), 'Gita Chant');
    await page.locator('#experience-detail-action').click();
    try {
      await page.locator('.verse-chant-panels').waitFor();
    } catch (error) {
      const visible = await page.locator('body > section:not([hidden]), body > main:not([hidden]), #app:not([hidden]), #error-view:not([hidden])').evaluateAll((elements) => elements.map((element) => `${element.id || element.tagName}:${element.textContent.trim().slice(0, 240)}`));
      const fileError = await page.locator('#file-error').innerText();
      throw new Error(`Gita Chant did not open: ${visible.join(' | ')}; source error: ${fileError}; runtime errors: ${errors.join(' | ')}; 404s: ${notFoundResponses.join(' | ')}`, { cause: error });
    }
    assert.deepEqual(await page.locator('html').evaluate((element) => ({ source: element.dataset.contentSource, book: element.dataset.contentBook })), { source: 'media-book', book: cases.find((item) => item.experience === 'gita-chant').book });
    assert.equal(await page.locator('.verse-chant-panel').count(), 3);
    assert.equal(await page.locator('[data-role="sanskrit"]').getAttribute('lang'), 'sa');
    assert.equal(await page.locator('[data-role="primary"]').getAttribute('lang'), 'en');
    assert.equal(await page.locator('[data-role="secondary"]').getAttribute('lang'), 'kn');
    assert.equal(await page.locator('#renderer-root').evaluate((root) => root.scrollHeight <= root.clientHeight + 1), true, 'desktop Gita Chant must fit without renderer scrolling');
    const chantBoxes = await page.locator('.verse-chant-panel').evaluateAll((panels) => panels.map((panel) => panel.getBoundingClientRect()));
    assert.ok(chantBoxes[0].right <= chantBoxes[1].left + 1 && chantBoxes[1].right <= chantBoxes[2].left + 1, 'desktop chant panels must not overlap');
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const { sid } of shortChants) {
      await page.goto(`${base}/player.html?play=gita-chant&sid=${sid}&lang=en&pid=${PRIMARY_PID}`, { waitUntil: 'networkidle' });
      await page.waitForFunction(() => Array.from(document.querySelectorAll('.verse-chant-text')).every((text) => text.dataset.fitCap));
      await assertChantSourceLines(page, 4);
    }
    await page.goto(`${base}/player.html?play=gita-chant&sid=${encodeURIComponent(longChant.sid)}&lang=en&pid=${PRIMARY_PID}`, { waitUntil: 'networkidle' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => {
      const panels = Array.from(document.querySelectorAll('.verse-chant-panel'));
      return panels.length && panels.every((panel) => panel.clientWidth < 390)
        && Array.from(document.querySelectorAll('.verse-chant-text')).every((text) => text.dataset.fitCap);
    });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const longRows = await page.locator('.verse-chant-text').evaluateAll((texts) => texts.map((text) => ({
      wrapped: text.dataset.wrapped,
      textAlign: getComputedStyle(text).textAlign,
      wordBreak: getComputedStyle(text.querySelector('.verse-chant-line')).wordBreak,
      overflowWrap: getComputedStyle(text.querySelector('.verse-chant-line')).overflowWrap,
      fitsHeight: text.scrollHeight <= text.parentElement.clientHeight - parseFloat(getComputedStyle(text.parentElement).paddingTop) - parseFloat(getComputedStyle(text.parentElement).paddingBottom) + 1
    })));
    beginScenario('Chant wrapping UI', longChant, chantCase);
    if (!longRows.some((row) => row.wrapped === 'true')) {
      activeScenario.reason = 'Selected longest verse did not wrap at this viewport';
      activeScenario = null;
      console.log('NOT EXERCISED: no wrapping in the selected longest verse');
    }
    longRows.filter((row) => row.wrapped === 'true').forEach((row) => {
      assert.equal(row.textAlign, 'center', 'wrapped Gita Chant text must be centred');
      assert.equal(row.wordBreak, 'normal', 'wrapped prose must not split words');
      assert.equal(row.overflowWrap, 'normal', 'wrapped prose must only break at normal opportunities');
      assert.equal(row.fitsHeight, true, 'wrapped prose must still fit the panel height');
    });
    passScenario();
    await page.goto(`${base}/player.html?play=gita-chant&sid=${encodeURIComponent(shortChants[0]?.sid || chantRows[0].sid)}&lang=kn&pid=${PRIMARY_PID}`, { waitUntil: 'networkidle' });
    await page.locator('.verse-chant-panels').waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => document.querySelector('.verse-chant-panels')?.clientHeight > 0);
    const mobileChantBoxes = await page.locator('.verse-chant-panel').evaluateAll((panels) => panels.map((panel) => panel.getBoundingClientRect()));
    assert.ok(mobileChantBoxes[0].bottom <= mobileChantBoxes[1].top + 1 && mobileChantBoxes[1].bottom <= mobileChantBoxes[2].top + 1, 'mobile chant panels must stack without overlap');
    assert.equal(await page.locator('#renderer-root').evaluate((root) => root.scrollHeight <= root.clientHeight + 1), true, 'mobile Gita Chant must fit without renderer scrolling');
    assert.equal(await page.locator('.verse-chant-panels').evaluate((panels) => panels.scrollHeight > panels.clientHeight * 2.9), true, 'each mobile language panel must receive one full available viewport');
    assert.equal(await page.locator('.verse-chant-panel').evaluateAll((panels) => panels.every((panel) => Math.abs(panel.getBoundingClientRect().height - panel.parentElement.clientHeight) <= 1)), true, 'all mobile language panels must match the available renderer height');
    assert.equal(await page.locator('.verse-chant-panels').evaluate((panels) => getComputedStyle(panels).scrollSnapType), 'y mandatory');
    assert.equal(await page.locator('.verse-chant-text').evaluateAll((texts) => texts.every((text) => text.scrollHeight <= text.parentElement.clientHeight - parseFloat(getComputedStyle(text.parentElement).paddingTop) - parseFloat(getComputedStyle(text.parentElement).paddingBottom) + 1)), true, 'every mobile chant text must fit its panel height');
    const mobilePrimarySizing = await page.locator('[data-role="primary"]').evaluate((element) => ({
      fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
      fitCap: Number.parseFloat(element.dataset.fitCap)
    }));
    assert.ok(mobilePrimarySizing.fontSize > 24, 'mobile chant text must remain comfortably readable');
    assert.ok(mobilePrimarySizing.fontSize <= mobilePrimarySizing.fitCap * 1.05 + 1, 'mobile chant text must not balloon beyond the typical-verse cap');
    await page.locator('.verse-chant-panels').evaluate((panels) => panels.scrollTo({ top: panels.children[1].offsetTop - panels.children[0].offsetTop, behavior: 'instant' }));
    await page.waitForFunction(() => {
      const panels = document.querySelector('.verse-chant-panels');
      const secondPanelTop = panels.children[1].offsetTop - panels.children[0].offsetTop;
      return Math.abs(panels.scrollTop - secondPanelTop) <= 2;
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.keyboard.press('a');
    await page.getByRole('heading', { name: 'Home', exact: true }).waitFor();
    if (yogaEnabled) {
      await page.locator('#gita-yoga-link').click();
      assert.equal(await page.locator('#experience-detail').isVisible(), true, 'experience selection must reveal its details before entering');
      assert.equal(await page.locator('#experience-detail-title').innerText(), 'Gita Yoga');
      await page.locator('#experience-detail-action').click();
      await page.locator('.gita-yoga-panel').first().waitFor();
      assert.ok((await page.locator('#sid-label').innerText()).trim());
      assert.equal(await page.locator('.gita-yoga-panel').count(), 3);
      assert.equal(await page.locator('.gita-yoga-field').count(), 8, 'each Gita Yoga data field must have exactly one UI element');
      assert.equal(await page.locator('[data-role]').evaluateAll((elements) => new Set(elements.map((element) => element.dataset.role)).size), 8, 'Gita Yoga roles must not be duplicated');
      assert.equal(await page.locator('.gita-yoga-sanskrit').evaluate((element) => getComputedStyle(element).backgroundColor), 'rgb(251, 246, 234)');
      assert.equal(await page.locator('.gita-yoga-language-panel').first().evaluate((element) => getComputedStyle(element).minHeight), '0px', 'language panels must use content-driven height');
      assert.equal(await page.locator('.gita-yoga-panels').evaluate((panels) => panels.clientHeight === panels.parentElement.clientHeight), true, 'desktop Gita Yoga must fill the fixed renderer area');
      assert.equal(await page.locator('.gita-yoga-language-panel').evaluateAll((panels) => new Set(panels.map((panel) => Math.round(panel.getBoundingClientRect().height))).size), 1, 'desktop language panels must share one fixed-height row');
      assert.equal(await page.locator('[data-role="sanskrit-words"]').evaluate((words) => words.getBoundingClientRect().top < document.querySelector('[data-role="shloka"]').getBoundingClientRect().top), true, 'desktop word-by-word text must precede the three shloka columns');
      assert.ok(Number(await page.locator('[data-role="shloka"]').evaluate((element) => getComputedStyle(element).fontWeight)) <= 550, 'Gita Yoga shloka typography must remain light');
      assert.equal(await page.locator('[data-language-panel="en"]').evaluate((element) => element.getBoundingClientRect().left < document.querySelector('[data-language-panel="kn"]').getBoundingClientRect().left), true, 'English must be the primary desktop panel for English content');
      await assertYogaTopColumnsDoNotOverlap(page);
      assert.notEqual(await page.locator('[data-role="shloka"]').innerText(), '—');
      if (yogaWithAudio) {
        await page.goto(`${base}/player.html?play=gita-yoga&sid=${encodeURIComponent(yogaWithAudio.sid)}&lang=en&pid=${PRIMARY_PID}`, { waitUntil: 'networkidle' });
        const source = new URL(yogaWithAudio.media.primaryAudioUrl || yogaWithAudio.media.chantFullSaUrl);
        const expected = source.protocol === 'file:' ? `/${path.relative(mediaRoot, fileURLToPath(source)).split(path.sep).join('/')}` : decodeURIComponent(source.pathname);
        assert.equal(decodeURIComponent(new URL(await page.locator('#audio').getAttribute('src')).pathname), expected);
      } else console.log('NOT EXERCISED: no Gita Yoga audio example');
      await page.keyboard.press('l');
      await page.getByRole('button', { name: 'ಕನ್ನಡ' }).click();
      assert.equal(await page.locator('[data-language-panel="kn"]').evaluate((element) => element.getBoundingClientRect().left < document.querySelector('[data-language-panel="en"]').getBoundingClientRect().left), true, 'Kannada must move to the primary desktop panel when content language changes');
      await assertYogaTopColumnsDoNotOverlap(page);
      await page.locator('#renderer-root').evaluate((root) => {
        root.querySelector('.gita-yoga-panels').style.paddingBottom = '1000px';
        root.scrollTop = root.scrollHeight;
      });
      await page.keyboard.press('ArrowRight');
      assert.equal(await page.locator('#renderer-root').evaluate((root) => root.scrollTop), 0, 'a newly rendered verse must start at the top');
      await page.locator('.gita-yoga-panels').evaluate((panels) => { panels.style.paddingBottom = ''; });

      await page.setViewportSize({ width: 1680, height: 950 });
      await page.goto(`${base}/player.html?play=gita-yoga&sid=${encodeURIComponent(primaryRow.sid)}&lang=kn&pid=${PRIMARY_PID}`, { waitUntil: 'networkidle' });
      assert.equal(await page.locator('#renderer-root').evaluate((root) => root.scrollHeight <= root.clientHeight + 1), true, 'a content-fitting desktop verse must not create a renderer scrollbar');
      await page.setViewportSize({ width: 1280, height: 720 });

      if (yogaWithoutAudio) {
      await page.goto(`${base}/player.html?play=gita-yoga&sid=${encodeURIComponent(yogaWithoutAudio.sid)}&pid=${PRIMARY_PID}`, { waitUntil: 'networkidle' });
      assert.equal(await page.locator('.gita-yoga-panel').count(), 3, 'missing work-in-progress audio must not prevent verse rendering');
      assert.equal(await page.locator('#play-button').isDisabled(), true, 'a verse without mapped Gita Yoga audio must disable playback');
      } else console.log('NOT EXERCISED: no Gita Yoga verse without mapped audio');
    }
    if (detailedSara) {
    await page.goto(`${base}/player.html?play=gita-sara&sid=${encodeURIComponent(detailedSara.sid)}&lang=en&pid=${PRIMARY_PID}`, { waitUntil: 'networkidle' });
    await page.locator('.gita-sara-layout').waitFor();
    assert.equal(await page.locator('.gita-sara-word').evaluate((element) => getComputedStyle(element).textAlign), 'center', 'Gita Sara word-by-word text must be centred');
    assert.equal(await page.locator('[data-sara-panel="questions"]').isHidden(), true, 'a profile without a saved preference starts with questions hidden');
    await page.keyboard.press('q');
    await page.locator('[data-sara-panel="questions"]').waitFor({ state: 'visible' });
    await page.goto(`${base}/player.html?play=gita-sara&sid=${encodeURIComponent(detailedSara.sid)}&lang=en&pid=${PRIMARY_PID}`, { waitUntil: 'networkidle' });
    await page.locator('[data-sara-panel="questions"]').waitFor({ state: 'visible' });
    assert.equal(await page.locator('[data-sara-panel="questions"]').isVisible(), true, 'a saved questions-on choice survives reload');
    assert.equal(await page.locator('#sid-label').innerText(), detailedSara.sid);
    assert.equal(await page.locator('[data-sara-panel]').count(), 3);
    beginScenario('Deck UI', detailedSara);
    assert.equal(await page.locator('.gita-sara-deck-frame').count(), 1, 'the associated Google deck is rendered without placeholder media');
    assert.equal(await page.locator('[data-media-action="previous"]').isHidden(), true);
    const deckUrl = new URL(await page.locator('.gita-sara-deck-frame').getAttribute('src'));
    const expectedDeck = new URL(detailedSara.media.decks.find((deck) => deck.sourceUrl === detailedSara.media.items[0].sourceUrl).embedUrl);
    assert.equal(deckUrl.pathname, expectedDeck.pathname, 'the displayed deck matches its configured source');
    for (const [key, value] of expectedDeck.searchParams) assert.equal(deckUrl.searchParams.get(key), value);
    passScenario();
    beginScenario('Questions UI', detailedSara);
    const questions247 = detailedSara.contemplation.lines;
    assert.equal(await page.locator('[data-role="question-stage"]').innerText(), `1. ${questions247[0].localized.en}`);
    await page.locator('[data-text-action="next"]').click();
    assert.equal(await page.locator('[data-role="question-stage"]').innerText(), `2. ${questions247[1].localized.en}`);
    await page.locator('[data-text-action="toggle-all"]').click();
    assert.equal(await page.locator('[data-role="question-stage"] p').count(), questions247.length);
    assert.deepEqual(await page.locator('[data-role="question-stage"] p').allTextContents(), questions247.map((question, index) => `${index + 1}. ${question.localized.en}`));
    passScenario();
    assert.equal(await page.locator('[data-role="question-stage"] p').first().evaluate((element) => getComputedStyle(element).textAlign), 'left');
    const questionLeftEdges = await page.locator('[data-role="question-stage"] p').evaluateAll((questions) => questions.map((question) => question.getBoundingClientRect().left));
    assert.ok(Math.max(...questionLeftEdges) - Math.min(...questionLeftEdges) < 2, 'all-question mode must give every question the same left edge');
    assert.equal(await page.locator('[data-role="meaning"]').getAttribute('lang'), 'en');
    const detailedAudio = new URL(detailedSara.media.primaryAudioUrl);
    const detailedAudioPath = detailedAudio.protocol === 'file:' ? `/${path.relative(mediaRoot, fileURLToPath(detailedAudio)).split(path.sep).join('/')}` : decodeURIComponent(detailedAudio.pathname);
    assert.equal(decodeURIComponent(new URL(await page.locator('#audio').getAttribute('src')).pathname), detailedAudioPath);
    assert.deepEqual(await page.locator('[data-sara-panel]').evaluateAll((panels) => panels.map((panel) => panel.dataset.saraPanel)), ['media', 'text', 'questions']);
    const saraWidths = await page.locator('[data-sara-panel]').evaluateAll((panels) => panels.map((panel) => panel.getBoundingClientRect().width));
    const threePanelWordSize = Number.parseFloat(await page.locator('[data-role="word"]').evaluate((element) => getComputedStyle(element).fontSize));
    assert.ok(Math.max(...saraWidths) - Math.min(...saraWidths) < 3, 'all three desktop panels must have equal width');
    assert.equal(await page.locator('#renderer-root').evaluate((root) => root.scrollHeight <= root.clientHeight + 1), true, 'desktop Gita Sara must fit without renderer scrolling');
    await page.keyboard.press('m');
    assert.equal(await page.locator('#questions-button').isVisible(), true, 'the shared menu exposes Questions only for a capable renderer');
    assert.equal(await page.locator('#questions-button .top-menu-label').innerText(), 'Questions (On)');
    await page.locator('#questions-button').click();
    await page.locator('[data-sara-panel="questions"]').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('[data-sara-panel="questions"]').isHidden(), true, 'Q hides the contemplation panel');
    const focusedWidths = await page.locator('[data-sara-panel="text"], [data-sara-panel="media"]').evaluateAll((panels) => panels.map((panel) => panel.getBoundingClientRect().width));
    assert.ok(Math.abs(focusedWidths[0] - saraWidths[0]) < 2, 'the illustration panel keeps its exact three-panel width');
    assert.ok(focusedWidths[1] > focusedWidths[0] * 1.9, 'the shloka panel receives the removed question-panel space');
    await page.waitForFunction((previous) => Number.parseFloat(getComputedStyle(document.querySelector('[data-role="word"]')).fontSize) > previous, threePanelWordSize);
    const focusedWordSize = Number.parseFloat(await page.locator('[data-role="word"]').evaluate((element) => getComputedStyle(element).fontSize));
    assert.ok(focusedWordSize > threePanelWordSize, 'word-by-word text uses the additional focused-view space');
    assert.equal(await page.locator('[data-sara-view-action]').count(), 0, 'question visibility controls do not occupy content panels');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('[data-sara-panel="questions"]').isHidden(), true, 'the focused view remains active across shloka navigation');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('q');
    await page.locator('[data-sara-panel="questions"]').waitFor({ state: 'visible' });
    assert.equal(await page.locator('[data-sara-panel="questions"]').isVisible(), true, 'Q restores the contemplation panel');
    await page.keyboard.press('c');
    await page.locator('#chapters-overlay').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.chapter-button').count(), chapterCount);
    for (const icon of await page.locator('.chapter-list-icon').all()) {
      assert.ok(await icon.getAttribute('src'), 'any displayed chapter icon has a source');
    }
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#edit-button, #workspace-overlay, #download-reminder').count(), 0, 'product playback contains no inline authoring UI');
    assert.equal(await page.locator('.gita-sara-deck-frame').count(), 1);
    assert.equal(await page.locator('.gita-sara-media-error').count(), 0);
    } else {
      console.log('NOT EXERCISED: no single Media example has a deck, multiple questions and audio');
      if (deckSara) {
        beginScenario('Deck UI', deckSara);
        await page.goto(`${base}/player.html?play=gita-sara&sid=${encodeURIComponent(deckSara.sid)}&lang=en&pid=${PRIMARY_PID}`, { waitUntil: 'domcontentloaded' });
        const frame = page.locator('.gita-sara-deck-frame');
        await frame.waitFor();
        const actual = new URL(await frame.getAttribute('src'));
        const expected = new URL(deckSara.media.decks.find((deck) => deck.sourceUrl === deckSara.media.items[0].sourceUrl).embedUrl);
        assert.equal(actual.pathname, expected.pathname);
        for (const [key, value] of expected.searchParams) assert.equal(actual.searchParams.get(key), value);
        passScenario();
      }
      if (questionsSara) {
        beginScenario('Questions UI', questionsSara);
        await page.goto(`${base}/player.html?play=gita-sara&sid=${encodeURIComponent(questionsSara.sid)}&lang=en&pid=${PRIMARY_PID}`, { waitUntil: 'domcontentloaded' });
        await page.locator('.gita-sara-layout').waitFor();
        await page.waitForFunction(() => document.documentElement.dataset.contentHydrating === 'false');
        if (await page.locator('[data-sara-panel="questions"]').isHidden()) await page.keyboard.press('q');
        await page.locator('[data-sara-panel="questions"]').waitFor({ state: 'visible' });
        assert.equal(await page.locator('[data-role="question-stage"]').innerText(), `1. ${questionsSara.contemplation.lines[0].localized.en}`);
        await page.locator('[data-text-action="next"]').click();
        assert.equal(await page.locator('[data-role="question-stage"]').innerText(), `2. ${questionsSara.contemplation.lines[1].localized.en}`);
        passScenario();
      }
    }

    if (illustratedSara) {
    await page.goto(`${base}/player.html?play=gita-sara&sid=${encodeURIComponent(illustratedSara.sid)}&lang=en&pid=${PRIMARY_PID}`, { waitUntil: 'domcontentloaded' });
    beginScenario('Illustration UI', illustratedSara);
    await page.locator('.gita-sara-media-image').waitFor();
    if (await page.locator('[data-sara-panel="questions"]').isHidden()) {
      await page.keyboard.press('q');
      await page.locator('[data-sara-panel="questions"]').waitFor({ state: 'visible' });
    }
    const illustrationSource = await page.locator('.gita-sara-media-image').getAttribute('src');
    assert.equal(decodeURIComponent(new URL(illustrationSource).pathname), `/${illustratedSara.media.items[0].sourceUrl}`, 'Gita Sara illustrations must resolve through the media root');
    assert.equal(await page.locator('.gita-sara-media-image').evaluate((image) => getComputedStyle(image).objectFit), 'cover');
    const threePanelImageWidth = await page.locator('[data-sara-panel="media"]').evaluate((panel) => panel.getBoundingClientRect().width);
    await page.keyboard.press('q');
    await page.locator('[data-sara-panel="questions"]').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.gita-sara-media-image').getAttribute('src'), illustrationSource, 'changing panel count must not change the visible illustration source');
    assert.ok(Math.abs(await page.locator('[data-sara-panel="media"]').evaluate((panel) => panel.getBoundingClientRect().width) - threePanelImageWidth) < 2, 'image framing remains identical because its panel width is invariant');
    await page.keyboard.press('q');
    await page.locator('[data-sara-panel="questions"]').waitFor({ state: 'visible' });
    if (illustratedSara.contemplation?.lines?.[0]?.localized.en) {
      assert.equal(await page.locator('[data-role="question-stage"]').innerText(), `1. ${illustratedSara.contemplation.lines[0].localized.en}`);
    }
    passScenario();
    } else console.log('NOT EXERCISED: no Media example has an illustration');

    if (silentIllustration) {
    beginScenario('Silent audio UI', silentIllustration);
    await page.goto(`${base}/player.html?play=gita-sara&sid=${encodeURIComponent(silentIllustration.sid)}&lang=en&pid=${PRIMARY_PID}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.documentElement.dataset.contentHydrating === 'false');
    assert.equal(decodeURIComponent(new URL(await page.locator('.gita-sara-media-image').getAttribute('src')).pathname), `/${silentIllustration.media.items[0].sourceUrl}`);
    assert.equal(await page.locator('#play-button').isDisabled(), true, 'a verse without audio remains usable');
    passScenario();
    } else console.log('NOT EXERCISED: no illustrated Media example without audio');

    const fallback = saraRows.find((row) => row.media.illustrations[0]?.isFallback && row.contemplation?.lines?.length === 1 && row.contemplation.lines[0].isFallback && row.contemplation.lines[0].localized.en);
    if (fallback) {
      beginScenario('Fallback UI', fallback);
      await page.goto(`${base}/player.html?play=gita-sara&sid=${encodeURIComponent(fallback.sid)}&lang=en&pid=${PRIMARY_PID}`, { waitUntil: 'domcontentloaded' });
      await page.locator('.gita-sara-media-image').waitFor();
      if (await page.locator('[data-sara-panel="questions"]').isHidden()) {
        await page.keyboard.press('q');
        await page.locator('[data-sara-panel="questions"]').waitFor({ state: 'visible' });
      }
      assert.equal(decodeURIComponent(new URL(await page.locator('.gita-sara-media-image').getAttribute('src')).pathname), `/${fallback.media.illustrations[0].sourceUrl}`);
      assert.equal(await page.locator('.gita-sara-media-image').getAttribute('alt'), fallback.media.illustrations[0].localized.en.altText);
      assert.equal(await page.locator('[data-role="question-stage"]').innerText(), `1. ${fallback.contemplation.lines[0].localized.en}`);
      assert.equal(await page.locator('[data-text-action="toggle-all"]').isHidden(), true, 'one question must remain in single-question mode');
      assert.equal(await page.locator('[data-media-action="next"]').isHidden(), true, 'single fallback media needs no navigation');
      passScenario();
    } else console.log('NOT EXERCISED: no verse has both a fallback illustration and a single fallback question');

    await page.keyboard.press('a');
    await page.locator('#gita-700-link').waitFor({ state: 'visible' });
    await page.locator('#gita-700-link').click();
    await page.locator('#experience-detail-action').click();
    await assert.doesNotReject(() => page.locator('#sid-label').waitFor());
    assert.ok((await page.locator('#sid-label').innerText()).trim());

    await page.goto(`${base}/player.html?play=gita-700&sid=${encodeURIComponent(primaryRow.sid)}&lang=kn&pid=${PRIMARY_PID}`, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    for (const { family, sample } of [
      { family: 'Gitaverse Noto Sans Latin', sample: 'Gitaverse' },
      { family: 'Gitaverse Noto Sans Devanagari', sample: 'श्रीमद्भगवद्गीता' },
      { family: 'Gitaverse Noto Sans Kannada', sample: 'ಶ್ರೀಮದ್ಭಗವದ್ಗೀತೆ' }
    ]) {
      await page.evaluate(({ family, sample }) => document.fonts.load(`16px "${family}"`, sample), { family, sample });
      assert.equal(await page.evaluate(({ family, sample }) => document.fonts.check(`16px "${family}"`, sample), { family, sample }), true, `Noto Sans must load for ${sample}`);
    }
    assert.match(await page.locator('body').evaluate((element) => getComputedStyle(element).fontFamily), /Gitaverse Noto Sans/);
    assert.equal(await page.locator('#sid-label').innerText(), primaryRow.sid);
    assert.equal(await page.locator('#language-button .top-menu-label').innerText(), 'Content language (ಕನ್ನಡ)');
    assert.equal(await page.locator('#help-button .top-menu-label').innerText(), 'Help');
    assert.ok((await page.locator('#chapter-title').innerText()).startsWith(`${primaryRow.cid} — `));
    assert.equal(await page.locator('.gita-700-panel').count(), 4);
    assert.equal(await page.locator('.gita-700-panel-word [data-role="word"]').evaluate((element) => getComputedStyle(element).textAlign), 'center', 'Gita 700 word-by-word text must be centred');
    assert.equal(await page.locator('[data-role="shloka"]').getAttribute('lang'), 'sa');
    assert.equal(await page.locator('[data-role="meaning"]').getAttribute('lang'), 'kn');
    assert.match(await page.locator('[data-role="shloka"]').evaluate((element) => getComputedStyle(element).fontFamily), /Gitaverse Noto Sans/);
    assert.equal(await page.locator('.gita-700-panel-content').evaluateAll((panels) => panels.every((panel) => {
      const text = panel.firstElementChild;
      return text.scrollHeight <= panel.clientHeight + 1 && text.scrollWidth <= panel.clientWidth + 1;
    })), true, 'Noto Sans content must fit every desktop panel');
    assert.equal(await page.locator('#play-button').isEnabled(), true);
    const primaryAudio = new URL(primaryRow.media.primaryAudioUrl);
    const expectedAudio = primaryAudio.protocol === 'file:' ? `/${path.relative(mediaRoot, fileURLToPath(primaryAudio)).split(path.sep).join('/')}` : decodeURIComponent(primaryAudio.pathname);
    assert.equal(decodeURIComponent(new URL(await page.locator('#audio').getAttribute('src')).pathname), expectedAudio);
    await page.locator('#play-button').click();
    await page.locator('#play-button[aria-label="Pause audio"]').waitFor();
    await page.locator('#play-button').click();
    await page.locator('#play-button[aria-label="Play audio"]').waitFor();

    await page.keyboard.press('m');
    assert.equal(await page.locator('#top-menu').isVisible(), true);
    await page.waitForFunction(() => document.activeElement?.id === 'chapters-button');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'chapters-button');
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'goto-button');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#top-menu').isVisible(), false);

    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#sid-label').innerText(), nextRow.sid);
    await page.keyboard.press('l');
    await page.getByRole('button', { name: 'English' }).click();
    assert.equal(new URL(page.url()).searchParams.has('lang'), false);
    assert.notEqual(await page.locator('[data-role="meaning"]').innerText(), '—');

    await page.keyboard.press('g');
    let invalidSid = '999999.999999';
    while (playerRows.some((row) => row.sid === invalidSid)) invalidSid = `9${invalidSid}`;
    await page.locator('#goto-input').fill(invalidSid);
    await page.locator('#goto-form').press('Enter');
    assert.match(await page.locator('#goto-error').innerText(), /not found/i);
    await page.locator('#goto-input').fill(secondaryRow.sid);
    await page.locator('#goto-form').press('Enter');
    assert.equal(await page.locator('#sid-label').innerText(), secondaryRow.sid);

    await page.keyboard.press('c');
    assert.equal(await page.locator('.chapter-button').count(), chapterCount);
    await page.locator('#chapters-overlay').waitFor({ state: 'visible' });
    assert.ok(await page.locator(`.chapter-button[data-cid="${primaryRow.cid}"]`).count());
    await page.waitForFunction(() => document.activeElement?.classList.contains('chapter-button'));
    await page.keyboard.press('Home');
    const firstChapter = await page.locator('.chapter-button').first().getAttribute('data-cid');
    await page.waitForFunction((cid) => document.activeElement?.dataset.cid === cid, firstChapter);
    await page.keyboard.press('Enter');
    assert.equal((await page.locator('#sid-label').innerText()).split('.')[0], firstChapter);
    assert.ok((await page.locator('#chapter-title').innerText()).startsWith(`${firstChapter} — `));

    await page.keyboard.press('h');
    assert.equal(await page.locator('#help-overlay').isVisible(), true);
    assert.equal(await page.getByText('Open Your journey', { exact: true }).isVisible(), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#help-overlay').isVisible(), false);
    await page.keyboard.press('k');
    assert.equal(await page.locator('#about-overlay').isVisible(), true);
    const deployedVersion = await page.locator('#about-version').innerText();
    assert.notEqual(deployedVersion, 'dev');
    await page.getByRole('button', { name: 'Version history' }).click();
    await page.locator('.about-history-item').first().waitFor();
    assert.ok((await page.locator('.about-history-item h3').first().innerText()).length > 0);
    assert.match(await page.locator('.about-history-metadata').first().innerText(), new RegExp(deployedVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.equal(await page.locator('.about-history-current').first().innerText(), 'Current');
    assert.match(await page.locator('.about-history-item').first().innerText(), /Seen on this device/);
    await page.getByRole('button', { name: '← Back to About' }).click();
    assert.equal(await page.getByRole('heading', { name: 'About MyGita' }).isVisible(), true);
    await page.keyboard.press('Escape');

    await page.locator('#footer-fullscreen-button').click();
    await page.locator('#footer-fullscreen-button[aria-label="Exit fullscreen"]').waitFor();
    await page.keyboard.press('h');
    assert.equal(await page.locator('#help-overlay').isVisible(), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#help-overlay').isVisible(), false);
    assert.equal(await page.locator('#footer-fullscreen-button').getAttribute('aria-label'), 'Exit fullscreen');
    await page.keyboard.press('f');
    await page.locator('#footer-fullscreen-button[aria-label="Enter fullscreen"]').waitFor();
    const accessibilityProblems = await page.evaluate(() => {
      const visibleButtonsWithoutNames = Array.from(document.querySelectorAll('button')).filter((button) => {
        if (button.hidden || getComputedStyle(button).display === 'none') return false;
        return !(button.getAttribute('aria-label') || button.textContent.trim() || button.getAttribute('title'));
      }).length;
      const invalidDialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter((dialog) => {
        const labelledBy = dialog.getAttribute('aria-labelledby');
        return dialog.getAttribute('aria-modal') !== 'true' || !labelledBy || !document.getElementById(labelledBy);
      }).length;
      return { visibleButtonsWithoutNames, invalidDialogs };
    });
    assert.deepEqual(accessibilityProblems, { visibleButtonsWithoutNames: 0, invalidDialogs: 0 });

    await page.goto(`${base}/player.html?play=gita-700&sid=${encodeURIComponent(primaryRow.sid)}&pid=${PRIMARY_PID}`, { waitUntil: 'networkidle' });
    assert.equal(await page.locator('#edit-button, #workspace-overlay, #download-reminder').count(), 0, 'clean products do not include the legacy product-data editor');

    await page.goto(`${base}/player.html?pid=${PRIMARY_PID}`, { waitUntil: 'networkidle' });
    assert.equal(await page.locator('#sid-label').innerText(), primaryRow.sid);
    await page.keyboard.press('a');
    await page.getByRole('heading', { name: 'Home', exact: true }).waitFor();
    assert.equal(await page.locator('#continue-journey-link').getAttribute('data-experience'), 'gita-700', 'Home must continue the most recently visited experience rather than the first chooser item');
    assert.equal(await page.locator('#continue-journey-title').innerText(), `Shloka ${primaryRow.sid}`);
    await page.evaluate(({ pid, primary, secondary }) => new Promise((resolve, reject) => {
      const request = indexedDB.open('gitaverse-profiles');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction('diksoochiEngagement', 'readwrite');
        transaction.objectStore('diksoochiEngagement').put({
          key: `${pid}:gita-700:${primary.sid}`, pid, experience: 'gita-700', sid: primary.sid, chapter: primary.cid,
          firstMeaningfulAt: new Date().toISOString(), lastMeaningfulAt: new Date().toISOString(), meaningfulVisitCount: 1, maxEngagementSeconds: 10
        });
        transaction.objectStore('diksoochiEngagement').put({
          key: `${pid}:gita-yoga:${primary.sid}`, pid, experience: 'gita-yoga', sid: primary.sid, chapter: primary.cid,
          firstMeaningfulAt: new Date().toISOString(), lastMeaningfulAt: new Date().toISOString(), meaningfulVisitCount: 2, maxEngagementSeconds: 20
        });
        transaction.objectStore('diksoochiEngagement').put({
          key: `${pid}:gita-700:${secondary.sid}`, pid, experience: 'gita-700', sid: secondary.sid, chapter: secondary.cid,
          firstMeaningfulAt: new Date().toISOString(), lastMeaningfulAt: new Date().toISOString(), meaningfulVisitCount: 1, maxEngagementSeconds: 10
        });
        transaction.oncomplete = () => { database.close(); resolve(); };
        transaction.onerror = () => reject(transaction.error);
      };
    }), { pid: PRIMARY_PID, primary: { sid: primaryRow.sid, cid: primaryRow.cid }, secondary: { sid: secondaryRow.sid, cid: secondaryRow.cid } });
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Home', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Details' }).isVisible(), true, 'old history must keep Details accessible');
    await page.getByRole('button', { name: 'Details' }).click();
    await page.getByRole('heading', { name: 'Your journey', exact: true }).waitFor();
    assert.equal(await page.locator('[data-journey-view="cards"] svg').count(), 1);
    assert.equal((await page.locator('[data-journey-view="cards"]').innerText()).trim(), '', 'journey view controls remain icon-only');
    const journeyRows = page.locator('#journey-table-body .journey-table-row');
    const recordedKeys = await journeyRows.evaluateAll((rows) => rows.map((row) => row.dataset.journeyKey));
    for (const key of [`${PRIMARY_PID}:gita-700:${primaryRow.sid}`, `${PRIMARY_PID}:gita-yoga:${primaryRow.sid}`, `${PRIMARY_PID}:gita-700:${secondaryRow.sid}`]) assert.ok(recordedKeys.includes(key), `legacy row ${key} remains separate`);
    const primaryRows = journeyRows.filter({ hasText: primaryRow.sid });
    assert.ok(await primaryRows.count() >= 2, 'the same SID in distinct experiences remains separate');
    assert.match(await primaryRows.first().innerText(), /Not recorded/);
    const firstKey = await journeyRows.first().getAttribute('data-journey-key');
    await journeyRows.first().focus(); await page.keyboard.press('Enter');
    assert.equal(await journeyRows.first().getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('#journey-table-body [data-journey-detail]').evaluateAll((rows, key) => rows.find((row) => row.dataset.journeyDetail === key && !row.hidden) != null, firstKey), true);
    await page.keyboard.press('Escape');
    assert.equal(await journeyRows.first().getAttribute('aria-expanded'), 'false');
    await page.getByRole('button', { name: 'Card view' }).click();
    assert.equal(await page.getByRole('button', { name: 'Card view' }).getAttribute('aria-pressed'), 'true');
    const cards = page.locator('#journey-cards .journey-card');
    await cards.first().focus(); await page.keyboard.press('Space');
    assert.equal(await cards.first().getAttribute('aria-expanded'), 'true');
    await page.getByRole('button', { name: '← Back' }).click();
    await page.getByRole('button', { name: 'Details' }).click();
    await page.locator('.journey-card').first().waitFor();
    assert.equal(await page.getByRole('button', { name: 'Card view' }).getAttribute('aria-pressed'), 'true', 'journey view preference must persist per profile');
    await page.getByRole('button', { name: '← Back' }).click();
    assert.equal(new URL(await page.locator('#gita-700-link').getAttribute('href'), base).searchParams.get('sid'), primaryRow.sid, 'experience link must carry the saved SID');
    await page.locator('#gita-700-link').click();
    await page.locator('#experience-detail-action').click();
    await page.locator('#sid-label').waitFor();
    assert.equal(await page.locator('#sid-label').innerText(), primaryRow.sid, 'experience selection must preserve the per-experience resume point');
    await page.locator('#play-button').click();
    await page.locator('#play-button[aria-label="Pause audio"]').waitFor();
    await page.keyboard.press('m');
    await page.getByRole('button', { name: /Your journey\s+J/ }).click();
    await page.getByRole('heading', { name: 'Your journey', exact: true }).waitFor();
    assert.equal(await page.locator('#audio').evaluate((audio) => audio.paused), true, 'opening journey from the player must pause audio');
    await page.getByRole('button', { name: 'Table view' }).click();
    await page.locator('.journey-table-row').first().focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('.journey-table-detail:not([hidden]) p').first().evaluate((element) => getComputedStyle(element).textAlign), 'center');
    await page.getByRole('button', { name: '← Back' }).click();
    assert.equal(await page.locator('#sid-label').innerText(), primaryRow.sid, 'journey Back must restore the originating player SID');
    assert.equal(await page.locator('#audio').evaluate((audio) => audio.paused), true, 'audio must remain paused after returning from journey');
    await page.keyboard.press('j');
    await page.getByRole('heading', { name: 'Your journey', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#sid-label').innerText(), primaryRow.sid, 'J and Escape must return to the player origin');
    await page.keyboard.press('a');
    await page.getByRole('heading', { name: 'Home', exact: true }).waitFor();

    await page.locator('[data-profile-pill]').first().click();
    assert.deepEqual(await page.locator('.profile-menu-options button').allTextContents(), ['My preferences', 'View / edit profile', 'Switch / manage profiles']);
    await page.getByRole('button', { name: 'My preferences' }).click();
    await page.locator('#profile-preferences-section').waitFor({ state: 'visible' });
    assert.equal(await page.getByRole('heading', { name: 'My preferences' }).isVisible(), true);
    assert.equal(await page.getByLabel('App language', { exact: true }).inputValue(), 'en');
    assert.equal(await page.getByRole('heading', { name: 'Languages by experience' }).isVisible(), true, 'existing profiles expose experience language preferences');
    assert.ok(await page.locator('.experience-language-card').count() >= 4, 'language preferences are grouped into experience cards');
    const gitaChantPreferences = page.locator('.experience-language-card').filter({ hasText: 'Gita Chant' });
    await gitaChantPreferences.locator('summary').click();
    assert.equal(await gitaChantPreferences.getByLabel('Primary panel').inputValue(), '', 'experience panels initially retain their configured defaults');
    await gitaChantPreferences.getByLabel('Primary panel').selectOption('kn');
    await page.getByRole('button', { name: 'Save profile' }).click();
    await page.getByRole('heading', { name: 'Home', exact: true }).waitFor();
    await page.locator('[data-profile-pill]').first().click();
    await page.getByRole('button', { name: 'My preferences' }).click();
    const savedGitaChantPreferences = page.locator('.experience-language-card').filter({ hasText: 'Gita Chant' });
    await savedGitaChantPreferences.locator('summary').click();
    assert.equal(await savedGitaChantPreferences.getByLabel('Primary panel').inputValue(), 'kn', 'panel language overrides persist with the profile');
    await savedGitaChantPreferences.getByRole('button', { name: 'Use experience defaults' }).click();
    await page.getByRole('button', { name: 'Save profile' }).click();
    await page.getByRole('heading', { name: 'Home', exact: true }).waitFor();

    await page.locator('[data-profile-pill]').first().click();
    await page.getByRole('button', { name: 'View / edit profile' }).click();
    assert.equal(await page.getByLabel('Name', { exact: true }).inputValue(), 'Regression Profile');
    await page.getByRole('button', { name: 'Cancel' }).click();

    await page.locator('[data-profile-pill]').first().click();
    await page.getByRole('button', { name: 'Switch / manage profiles' }).click();
    await page.getByRole('heading', { name: 'Switch profile' }).waitFor();
    await page.getByRole('button', { name: /Add another profile/ }).click();
    await createProfile(page, 'Second Regression');
    assert.match(await page.locator('[data-profile-pill]').first().getAttribute('aria-label'), /Second Regression/);
    await page.locator('[data-profile-pill]').first().click();
    await page.getByRole('button', { name: 'Switch / manage profiles' }).click();
    await page.locator('.profile-select').filter({ hasText: 'Regression Profile' }).click();
    await page.getByRole('heading', { name: 'Home', exact: true }).waitFor();
    assert.match(await page.locator('[data-profile-pill]').first().getAttribute('aria-label'), /Regression Profile/);
    await page.locator('[data-profile-pill]').first().click();
    await page.getByRole('button', { name: 'Switch / manage profiles' }).click();
    assert.equal(await page.locator('.profile-card').count(), 2);
    const secondCard = page.locator('.profile-card').filter({ hasText: 'Second Regression' });
    const confirmDelete = page.waitForEvent('dialog');
    await secondCard.getByRole('button', { name: 'Delete' }).click();
    const dialog = await confirmDelete;
    assert.equal(dialog.type(), 'confirm');
    await dialog.accept();
    await page.waitForFunction(() => document.querySelectorAll('.profile-card').length === 1);
    assert.equal(await page.locator('.profile-card').count(), 1);
    await page.getByRole('button', { name: 'Back' }).click();

    await page.goto(`${base}/player.html?play=gita-sara&sid=${encodeURIComponent(saraExample.sid)}&lang=en&pid=${PRIMARY_PID}`, { waitUntil: 'domcontentloaded' });
    await page.locator('.gita-sara-layout').waitFor();
    if (await page.locator('[data-sara-panel="questions"]').isHidden()) {
      await page.keyboard.press('q');
      await page.waitForFunction(() => document.querySelector('[data-sara-panel="questions"]')?.hidden === false);
    }
    await page.keyboard.press('q');
    await page.waitForFunction(() => document.querySelector('[data-sara-panel="questions"]')?.hidden === true);
    await page.reload({ waitUntil: 'networkidle' });
    if (await page.locator('#profile-selection').isVisible()) {
      await page.locator('.profile-select').filter({ hasText: 'Regression Profile' }).click();
    }
    try {
      await page.locator('.gita-sara-layout').waitFor();
    } catch (error) {
      const visible = await page.locator('body > section:not([hidden]), body > main:not([hidden]), #app:not([hidden]), #error-view:not([hidden])').evaluateAll((elements) => elements.map((element) => `${element.id || element.tagName}:${element.textContent.trim().slice(0, 280)}`));
      throw new Error(`Gita Sara did not restore after reload: ${visible.join(' | ')}; runtime errors: ${errors.join(' | ')}`, { cause: error });
    }
    await page.waitForFunction(() => document.querySelector('[data-sara-panel="questions"]')?.hidden === true);
    assert.equal(await page.locator('[data-sara-panel="questions"]').isHidden(), true, 'the Gita Sara view persists per profile across reload');
    await page.keyboard.press('q');
    await page.locator('[data-sara-panel="questions"]').waitFor({ state: 'visible' });
    console.log('CHECK: remote media experiences and profile persistence verified');

    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await mobile.addInitScript(() => {
      window.__MYGITA_TEST_PROFILE_NAMES = {};
      window.__MYGITA_PROFILE_API__ = { async getSession() { return { ok: true, profileIds: [] }; }, async getProfile(profileId) { return { ok: true, profile: { profileId, fields: { name: window.__MYGITA_TEST_PROFILE_NAMES[profileId] || profileId, preferred_language: 'English' } } }; }, async verifyProfile(profileId) { return this.getProfile(profileId); }, async forgetSession() { return { ok: true }; }, async renderVerificationTurnstile() { return { token: async () => 'test-token', reset() {} }; } };
    });
    await routeLocalMedia(mobile);
    await stubExternalAnalytics(mobile);
    const mobilePage = await mobile.newPage();
    await mobilePage.goto(`${base}/player.html?play=gita-700&sid=${encodeURIComponent(primaryRow.sid)}`, { waitUntil: 'networkidle' });
    await createProfile(mobilePage, 'Mobile Regression', { expectHome: false });
    await mobilePage.locator('#sid-label').waitFor({ state: 'visible' });
    await mobilePage.keyboard.press('a');
    await mobilePage.getByRole('heading', { name: 'Home', exact: true }).waitFor();
    assert.equal(await mobilePage.locator('#diksoochi-journey-empty').isVisible(), true, 'mobile Diksoochi must show its compact journey state');
    for (const experience of ['gita-700', 'gita-sara']) {
      await mobilePage.goto(`${base}/player.html?play=${experience}&sid=${encodeURIComponent(saraExample.sid)}&pid=${MOBILE_PID}`, { waitUntil: 'domcontentloaded' });
      const word = mobilePage.locator('[data-role="word"]');
      await word.waitFor({ state: 'visible' });
      assert.equal(await word.evaluate((element) => getComputedStyle(element).textAlign), 'center', `${experience} word-by-word text must be centred on mobile`);
    }
    if (yogaEnabled) {
      await mobilePage.goto(`${base}/player.html?play=gita-yoga&sid=${encodeURIComponent(primaryRow.sid)}&pid=${MOBILE_PID}`, { waitUntil: 'networkidle' });
      const yogaBoxes = await mobilePage.locator('.gita-yoga-panel').evaluateAll((panels) => panels.map((panel) => {
        const box = panel.getBoundingClientRect();
        return { left: box.left, top: box.top };
      }));
      assert.equal(new Set(yogaBoxes.map(({ left }) => Math.round(left))).size, 1, 'mobile Gita Yoga panels must share one column');
      assert.equal(new Set(yogaBoxes.map(({ top }) => Math.round(top))).size, 3, 'mobile Gita Yoga panels must occupy separate rows');
      assert.equal(await mobilePage.locator('[data-role="kn-transliteration"]').isVisible(), true, 'mobile language panels must retain their transliteration');
      assert.equal(await mobilePage.locator('[data-role="sanskrit-words"]').evaluate((words) => words.getBoundingClientRect().top > document.querySelector('[data-role="shloka"]').getBoundingClientRect().top), true, 'mobile must retain shloka before Sanskrit word-by-word text');
    }
    await mobilePage.goto(`${base}/player.html?play=gita-sara&sid=${encodeURIComponent(saraExample.sid)}&lang=en&pid=${MOBILE_PID}`, { waitUntil: 'domcontentloaded' });
    await mobilePage.locator('.gita-sara-layout').waitFor();
    assert.equal(await mobilePage.locator('[data-sara-panel="questions"]').isHidden(), true, 'questions start hidden for a new mobile profile');
    await mobilePage.keyboard.press('q');
    await mobilePage.locator('[data-sara-panel="questions"]').waitFor({ state: 'visible' });
    assert.deepEqual(await mobilePage.locator('[data-sara-panel]').evaluateAll((panels) => panels.map((panel) => panel.dataset.saraPanel)), ['media', 'text', 'questions']);
    const saraMobileBoxes = await mobilePage.locator('[data-sara-panel]').evaluateAll((panels) => panels.map((panel) => ({ left: panel.getBoundingClientRect().left, top: panel.getBoundingClientRect().top })));
    assert.equal(new Set(saraMobileBoxes.map(({ left }) => Math.round(left))).size, 1, 'mobile Gita Sara panels must share one column');
    assert.ok(saraMobileBoxes.every(({ top }, index) => index === 0 || top > saraMobileBoxes[index - 1].top), 'mobile Gita Sara panels must stack in media, text, question order');
    const saraTextBoxes = await mobilePage.locator('.gita-sara-text').evaluateAll((fields) => fields.map((field) => {
      const box = field.getBoundingClientRect();
      return { top: box.top, bottom: box.bottom };
    }));
    assert.ok(saraTextBoxes.every((box, index) => index === 0 || box.top >= saraTextBoxes[index - 1].bottom), 'mobile Gita Sara text fields must flow without overlap');
    assert.equal(await mobilePage.locator('.gita-sara-text-panel').evaluate((panel) => panel.scrollHeight <= panel.clientHeight + 1), true, 'mobile Gita Sara text panel must grow to fit its content');
    await mobilePage.keyboard.press('q');
    await mobilePage.locator('[data-sara-panel="questions"]').waitFor({ state: 'hidden' });
    assert.equal(await mobilePage.locator('[data-sara-panel="questions"]').isHidden(), true, 'mobile Q hides questions without creating a parallel layout');
    const focusedMobileBoxes = await mobilePage.locator('[data-sara-panel="text"], [data-sara-panel="media"]').evaluateAll((panels) => panels.map((panel) => ({ left: panel.getBoundingClientRect().left, top: panel.getBoundingClientRect().top })));
    assert.equal(new Set(focusedMobileBoxes.map(({ left }) => Math.round(left))).size, 1, 'mobile focused panels remain one full-width column');
    assert.ok(focusedMobileBoxes[1].top > focusedMobileBoxes[0].top, 'mobile focused panels retain media-before-text order');
    await checkSaraSwipes(mobilePage, base, saraRows);
    await mobilePage.goto(`${base}/player.html?play=gita-700&sid=${encodeURIComponent(primaryRow.sid)}&pid=${MOBILE_PID}`, { waitUntil: 'networkidle' });
    await mobilePage.keyboard.press('m');
    assert.equal(await mobilePage.locator('#questions-button').isHidden(), true, 'Questions stays hidden for renderers that do not yet support it');
    await mobilePage.keyboard.press('m');
    const boxes = await mobilePage.locator('.gita-700-panel').evaluateAll((panels) => panels.map((panel) => panel.getBoundingClientRect().top));
    assert.ok(boxes.every((top, index) => index === 0 || top > boxes[index - 1]), 'mobile panels must stack vertically');
    assert.equal(await mobilePage.locator('.controlbar').evaluate((element) => getComputedStyle(element).position), 'fixed');
    assert.equal(await mobilePage.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true);
    await mobilePage.evaluate(() => {
      const target = document.getElementById('renderer-root');
      const start = new Touch({ identifier: 1, target, clientX: 320, clientY: 300 });
      const end = new Touch({ identifier: 1, target, clientX: 70, clientY: 305 });
      target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [start], targetTouches: [start] }));
      target.dispatchEvent(new TouchEvent('touchend', { bubbles: true, changedTouches: [end] }));
    });
    await mobilePage.locator('#sid-label').waitFor();
    assert.equal(await mobilePage.locator('#sid-label').innerText(), nextRow.sid);
    await mobilePage.setViewportSize({ width: 844, height: 390 });
    const landscapeBoxes = await mobilePage.locator('.gita-700-panel').evaluateAll((panels) => panels.map((panel) => panel.getBoundingClientRect().top));
    assert.ok(landscapeBoxes.every((top, index) => index === 0 || top > landscapeBoxes[index - 1]), 'mobile landscape panels must remain vertically stacked');
    await mobile.close();
    console.log('CHECK: mobile renderer regression verified');

    const migrationContext = await browser.newContext();
    await routeLocalMedia(migrationContext);
    await stubExternalAnalytics(migrationContext);
    const migrationPage = await migrationContext.newPage();
    await migrationPage.goto(`${base}/offline.html`, { waitUntil: 'domcontentloaded' });
    await migrationPage.evaluate(() => new Promise((resolve, reject) => {
      const request = indexedDB.open('gitaverse-profiles', 2);
      request.onupgradeneeded = () => {
        const database = request.result;
        database.createObjectStore('profiles', { keyPath: 'pid', autoIncrement: true });
        database.createObjectStore('settings', { keyPath: 'key' });
        database.createObjectStore('resumePoints', { keyPath: 'pid' });
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction(['profiles', 'settings'], 'readwrite');
        transaction.objectStore('profiles').put({
          pid: 1, name: 'Legacy Kannada', dob: '1990-01-01', gender: '', language: 'kn',
          photo: '', analyticsProfileId: 'legacy-regression', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z'
        });
        transaction.objectStore('settings').put({ key: 'defaultPid', value: 1 });
        transaction.oncomplete = () => { database.close(); resolve(); };
        transaction.onerror = () => reject(transaction.error);
      };
    }));
    await migrationPage.goto(`${base}/player.html?play=gita-700&sid=${encodeURIComponent(primaryRow.sid)}&pid=1`, { waitUntil: 'networkidle' });
    assert.equal(await migrationPage.locator('#help-button .top-menu-label').innerText(), 'ಸಹಾಯ');
    assert.equal(await migrationPage.locator('#language-button .top-menu-label').innerText(), 'ವಿಷಯ ಭಾಷೆ (ಕನ್ನಡ)');
    const migratedProfile = await migrationPage.evaluate(() => new Promise((resolve, reject) => {
      const request = indexedDB.open('gitaverse-profiles');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const get = database.transaction('profiles').objectStore('profiles').get(1);
        get.onerror = () => reject(get.error);
        get.onsuccess = () => { database.close(); resolve(get.result); };
      };
    }));
    assert.equal(migratedProfile.interfaceLanguage, 'kn');
    assert.equal(migratedProfile.contentLanguage, 'kn');
    assert.equal(Object.hasOwn(migratedProfile, 'language'), false);
    await migrationContext.close();

    const languageContext = await browser.newContext();
    await languageContext.addInitScript(() => {
      const languageProfileId = 'GJ-0000-0005';
      window.__MYGITA_TEST_PROFILE_NAMES = { [languageProfileId]: 'Kannada Interface' };
      window.__MYGITA_PROFILE_API__ = {
        async getSession() { return { ok: true, profileIds: [] }; },
        async getProfile(profileId) {
          return {
            ok: true,
            profile: {
              profileId,
              fields: {
                name: window.__MYGITA_TEST_PROFILE_NAMES[profileId] || profileId,
                preferred_language: profileId === languageProfileId ? 'Kannada' : 'English'
              }
            }
          };
        },
        async verifyProfile(profileId) { return this.getProfile(profileId); },
        async forgetSession() { return { ok: true }; },
        async renderVerificationTurnstile() { return { token: async () => 'test-token', reset() {} }; }
      };
    });
    await routeLocalMedia(languageContext);
    await stubExternalAnalytics(languageContext);
    const languagePage = await languageContext.newPage();
    await languagePage.goto(`${base}/player.html`, { waitUntil: 'networkidle' });
    await createProfile(languagePage, 'Kannada Interface', { expectHome: false, pid: 'GJ-0000-0005' });
    await languagePage.getByRole('heading', { name: 'ಮುಖಪುಟ', exact: true }).waitFor();
    await languagePage.getByRole('heading', { name: 'ಅನುಭವವನ್ನು ಆಯ್ಕೆಮಾಡಿ' }).waitFor();
    await languagePage.locator('#gita-700-link').click();
    await languagePage.locator('#experience-detail-action').click();
    await languagePage.locator('#sid-label').waitFor();
    assert.equal(await languagePage.locator('#help-button .top-menu-label').innerText(), 'ಸಹಾಯ');
    assert.equal(await languagePage.locator('#language-button .top-menu-label').innerText(), 'ವಿಷಯ ಭಾಷೆ (ಕನ್ನಡ)');
    assert.ok((await languagePage.locator('#chapter-title').innerText()).trim());
    await languagePage.goto(`${base}/player.html?play=gita-700&sid=${encodeURIComponent(primaryRow.sid)}&lang=kn&pid=GJ-0000-0005`, { waitUntil: 'networkidle' });
    assert.equal(await languagePage.locator('#help-button .top-menu-label').innerText(), 'ಸಹಾಯ');
    assert.equal(await languagePage.locator('#language-button .top-menu-label').innerText(), 'ವಿಷಯ ಭಾಷೆ (ಕನ್ನಡ)');
    assert.equal(await languagePage.locator('#chapter-title').innerText(), `${primaryRow.cid} — ${primaryRow.languages.kn.chapterName}`);
    await languageContext.close();

    const fileContext = await browser.newContext();
    fileContext.setDefaultTimeout(15000);
    fileContext.setDefaultNavigationTimeout(20000);
    await fileContext.addInitScript(() => {
      window.__MYGITA_TEST_PROFILE_NAMES = {};
      window.__MYGITA_PROFILE_API__ = { async getSession() { return { ok: true, profileIds: [] }; }, async getProfile(profileId) { return { ok: true, profile: { profileId, fields: { name: window.__MYGITA_TEST_PROFILE_NAMES[profileId] || profileId, preferred_language: 'English' } } }; }, async verifyProfile(profileId) { return this.getProfile(profileId); }, async forgetSession() { return { ok: true }; }, async renderVerificationTurnstile() { return { token: async () => 'test-token', reset() {} }; } };
    });
    await stubExternalAnalytics(fileContext);
    const filePage = await fileContext.newPage();
    const fileRuntimeErrors = [];
    filePage.on('pageerror', (error) => fileRuntimeErrors.push(error.stack || error.message));
    filePage.on('console', (message) => {
      if (message.type() !== 'error') return;
      const location = message.location();
      fileRuntimeErrors.push(`${message.text()}${location.url ? ` (${location.url}:${location.lineNumber}:${location.columnNumber})` : ''}`);
    });
    console.log('CHECK: file-mode harness');
    const engineRoot = process.env.VERSES_ENGINE_ROOT || path.resolve(root, '../../engine');
    const fileUrl = pathToFileURL(path.resolve(engineRoot, '../index.html')).href + `?play=gita-700&sid=${encodeURIComponent(primaryRow.sid)}#file-regression`;
    await filePage.goto(fileUrl, { waitUntil: 'domcontentloaded' });
    await filePage.waitForURL((url) => url.pathname.endsWith('/engine/player.html') && url.searchParams.get('play') === 'gita-700' && url.searchParams.get('sid') === primaryRow.sid && url.hash === '#file-regression');
    assert.equal(new URL(filePage.url()).hash, '#file-regression', 'the root launcher preserves the URL fragment');
    await filePage.evaluate(() => document.fonts.ready);
    await filePage.evaluate(() => document.fonts.load('16px "Gitaverse Noto Sans Kannada"', 'ಶ್ರೀಮದ್ಭಗವದ್ಗೀತೆ'));
    assert.equal(await filePage.evaluate(() => document.fonts.check('16px "Gitaverse Noto Sans Kannada"', 'ಶ್ರೀಮದ್ಭಗವದ್ಗೀತೆ')), true, 'file mode must load bundled Noto Sans Kannada');
    assert.equal(await filePage.locator('#distribution-chooser').isHidden(), true, 'the local engine embeds stable product configuration');
    await filePage.locator('#profile-setup').waitFor({ state: 'visible' });
    assert.equal(await filePage.locator('#profile-setup').isVisible(), true, 'profile setup is immediately available');
    await createProfile(filePage, 'File Regression', { expectHome: false });
    await filePage.locator('#home-collections-input').setInputFiles(mediaRoot);
    console.log('CHECK: file-mode media selected and profile created');
    await filePage.locator('#sid-label').waitFor();
    console.log('CHECK: file-mode destination opened');
    assert.equal(await filePage.locator('#sid-label').innerText(), primaryRow.sid, 'file-mode direct destination must continue after selecting collections');
    await filePage.keyboard.press('ArrowRight');
    const reopenedSid = (await filePage.locator('#sid-label').innerText()).trim();
    await filePage.waitForFunction(async ({pid, sid}) => new Promise((resolve) => {
      const request = indexedDB.open('gitaverse-profiles'); request.onsuccess = () => { const db = request.result; const get = db.transaction('resumePoints').objectStore('resumePoints').get(pid); get.onsuccess = () => { const match = get.result?.s25b?.last?.sid === sid; db.close(); resolve(match); }; };
    }), {pid: FILE_PID, sid: reopenedSid});
    await filePage.goto(pathToFileURL(path.resolve(engineRoot, '../index.html')).href, {waitUntil:'domcontentloaded'});
    await filePage.locator('#diksoochi').waitFor({state:'visible'});
    assert.match(await filePage.locator('#continue-journey-link').innerText(), new RegExp(reopenedSid.replace('.', '\\.')), 'file-mode pending Continue identifies the saved verse');
    assert.match(await filePage.locator('#continue-journey-link').innerText(), /Gita 700/i, 'file-mode pending Continue identifies the saved experience');
    const pendingLastView = await filePage.evaluate((pid) => new Promise((resolve, reject) => { const request = indexedDB.open('gitaverse-profiles'); request.onerror = () => reject(request.error); request.onsuccess = () => { const db = request.result; const get = db.transaction('resumePoints').objectStore('resumePoints').get(pid); get.onsuccess = () => { const view = get.result?.s25b?.lastView?.value; db.close(); resolve(view); }; }; }), FILE_PID);
    assert.equal(pendingLastView, 'experience', 'waiting for Media does not record Home as the last view');
    await filePage.locator('#home-collections-input').setInputFiles(mediaRoot);
    await filePage.waitForFunction((sid) => document.querySelector('#sid-label')?.innerText.trim() === sid, reopenedSid);
    assert.equal((await filePage.locator('#sid-label').innerText()).trim(), reopenedSid, 'file relaunch resumes the saved verse after selecting Media');
    await filePage.evaluate((pid) => new Promise((resolve, reject) => {
      const request = indexedDB.open('gitaverse-profiles'); request.onerror = () => reject(request.error);
      request.onsuccess = () => { const db = request.result; const tx = db.transaction('resumePoints','readwrite'); const store = tx.objectStore('resumePoints'); const get = store.get(pid);
        get.onsuccess = () => { const row = get.result || {pid}; const savedAt = new Date().toISOString(); row.s25b = {...row.s25b, last:{product:'sukta',book:'purusha-sukta',experience:'sukta-chant',sid:'1.1',language:'en',savedAt}, lastView:{value:'experience',savedAt}}; store.put(row); };
        tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => reject(tx.error); };
    }), FILE_PID);
    await filePage.goto(pathToFileURL(path.resolve(engineRoot, '../index.html')).href, {waitUntil:'domcontentloaded'});
    await filePage.locator('#diksoochi').waitFor({state:'visible'});
    await filePage.locator('#home-collections-input').setInputFiles(mediaRoot);
    await filePage.waitForFunction(() => document.documentElement.dataset.contentBook === 'purusha-sukta' && document.querySelector('#sid-label')?.innerText.trim() === '1.1');
    await filePage.keyboard.press('a'); await filePage.locator('#diksoochi').waitFor({state:'visible'});
    await filePage.goto(pathToFileURL(path.resolve(engineRoot, '../index.html')).href, {waitUntil:'domcontentloaded'});
    await filePage.locator('#diksoochi').waitFor({state:'visible'});
    await filePage.locator('#continue-journey-link').click();
    await filePage.locator('#home-collections-input').setInputFiles(mediaRoot);
    await filePage.waitForFunction(() => document.documentElement.dataset.contentBook === 'purusha-sukta' && document.querySelector('#sid-label')?.innerText.trim() === '1.1');
    await filePage.goto(fileUrl, {waitUntil:'domcontentloaded'});
    await filePage.locator('#home-collections-input').setInputFiles(mediaRoot);
    await filePage.locator('#sid-label').waitFor({state:'visible'});
    await filePage.waitForFunction(() => document.documentElement.dataset.contentHydrating === 'false');
    await filePage.keyboard.press('ArrowRight');
    await filePage.waitForFunction(() => document.querySelector('#audio')?.getAttribute('src')?.startsWith('blob:'));
    const originalLocalAudio = await filePage.locator('#audio').getAttribute('src');
    assert.match(originalLocalAudio, /^blob:/, 'file mode resolves relative audio inside the selected media folder');
    await filePage.evaluate(({ pid, primary }) => new Promise((resolve, reject) => {
      const request = indexedDB.open('gitaverse-profiles');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction('diksoochiEngagement', 'readwrite');
        transaction.objectStore('diksoochiEngagement').put({
          key: `${pid}:gita-700:${primary.sid}`, pid, experience: 'gita-700', sid: primary.sid, chapter: primary.cid,
          firstMeaningfulAt: new Date().toISOString(), lastMeaningfulAt: new Date().toISOString(), meaningfulVisitCount: 1, maxEngagementSeconds: 10
        });
        transaction.oncomplete = () => { database.close(); resolve(); };
        transaction.onerror = () => reject(transaction.error);
      };
    }), { pid: FILE_PID, primary: { sid: primaryRow.sid, cid: primaryRow.cid } });
    console.log('CHECK: file-mode journey fixture stored');
    await filePage.keyboard.press('a');
    await filePage.waitForFunction(() => document.querySelector('#home-collections-title')?.textContent === 'Local media ready');
    assert.equal(await filePage.locator('#home-collections-title').innerText(), 'Local media ready');
    await filePage.getByRole('button', { name: 'Details' }).click();
    await filePage.locator('#journey-table-body tr').first().waitFor();
    console.log('CHECK: file-mode journey opened');
    assert.equal(await filePage.locator('#journey-table-body .journey-table-row').count(), 1, 'file-mode journey details must reuse the Home collection choice');
    await filePage.getByRole('button', { name: '← Back' }).click();
    await filePage.reload({ waitUntil: 'domcontentloaded' });
    await filePage.locator('#diksoochi').waitFor({ state: 'visible' });
    await filePage.getByRole('button', { name: 'Details' }).click();
    await filePage.locator('#journey-details').waitFor({ state: 'visible' });
    assert.equal(await filePage.locator('#journey-table-body .journey-table-row').count(), 1, 'file-mode history remains available before selecting Media');
    await filePage.locator('#journey-table-body .journey-table-row').first().click();
    await filePage.locator('#journey-table-body [data-journey-detail]:not([hidden])').getByRole('button', {name:'Open verse'}).click();
    await filePage.locator('#diksoochi').waitFor({state:'visible'});
    await filePage.locator('#home-collections-input').setInputFiles(mediaRoot);
    await filePage.waitForFunction((sid) => document.querySelector('#sid-label')?.textContent.trim() === sid, primaryRow.sid);
    assert.equal((await filePage.locator('#sid-label').innerText()).trim(), primaryRow.sid, 'file-mode history destination opens after Media selection');
    await filePage.keyboard.press('a'); await filePage.locator('#diksoochi').waitFor({state:'visible'});
    await filePage.keyboard.press('e');
    assert.equal(await filePage.locator('#workspace-overlay').count(), 0, 'Home contains no inline editing workspace');
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await filePage.locator('#home-collections-input').setInputFiles(mediaRoot);
      await filePage.locator('#home-collections').waitFor();
      await filePage.waitForFunction(() => document.querySelector('#home-collections')?.getAttribute('aria-busy') === 'false');
      await filePage.locator('#gita-700-link').click();
      await filePage.locator('#experience-detail-action').click();
      await filePage.locator('#sid-label').waitFor();
      assert.match(await filePage.locator('#audio').getAttribute('src'), /^blob:/, `media reselection ${attempt} recreates a playable local blob URL`);
      await filePage.keyboard.press('e');
      assert.equal(await filePage.locator('#workspace-overlay').count(), 0, 'media-folder playback contains no legacy product-data editor');
      assert.deepEqual(fileRuntimeErrors, [], `media reselection ${attempt} must not emit browser errors`);
      if (attempt < 5) {
        await filePage.keyboard.press('a');
        await filePage.waitForFunction(() => document.querySelector('#home-collections-title')?.textContent === 'Local media ready');
      }
    }
    console.log('CHECK: file-mode media reselected 5 times');
    console.log('CHECK: file-mode media-only playback verified');
    assert.deepEqual(fileRuntimeErrors, [], 'direct file-mode player must not emit manifest, version, or catalog CORS errors');
    await fileContext.close();

    for (const [width, height, layout] of [[1440, 900, 'desktop'], [390, 844, 'mobile']]) {
      await page.setViewportSize({ width, height });
      for (const experience of visible.filter((id) => ['gita-700', 'gita-yoga', 'gita-sara', 'gita-chant'].includes(id))) {
        for (const { sid } of referenceRows) {
          for (const language of ['en', 'kn']) {
            await page.goto(`${base}/player.html?play=${experience}&sid=${sid}&lang=${language}&pid=${PRIMARY_PID}`, { waitUntil: 'domcontentloaded' });
            const reference = page.locator('.verse-source-reference');
            await reference.waitFor({ state: 'visible' });
            const geometry = await page.evaluate(async () => {
              await document.fonts.ready;
              for (let frame = 0; frame < 4; frame += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
              const element = document.querySelector('.verse-source-reference');
              const verse = element.parentElement;
              const container = verse.closest('.gita-700-panel-content, .gita-yoga-shloka, .gita-sara-shloka, .verse-chant-panel');
              const bounds = container.getBoundingClientRect();
              const parts = [element, ...verse.querySelectorAll('.verse-source-body, .verse-chant-line')];
              const outside = parts.filter((part) => { const box = part.getBoundingClientRect(); return box.left < bounds.left - 1 || box.right > bounds.right + 1 || box.top < bounds.top - 1 || box.bottom > bounds.bottom + 1; }).map((part) => ({ text: part.textContent, box: part.getBoundingClientRect().toJSON(), bounds: bounds.toJSON() }));
              const font = parseFloat(getComputedStyle(element).fontSize);
              return { font, verseFont: parseFloat(getComputedStyle(verse).fontSize), outside, scrollHeight: verse.scrollHeight, clientHeight: verse.clientHeight, scrollWidth: verse.scrollWidth, clientWidth: verse.clientWidth, clipped: outside.length > 0 || verse.scrollHeight > verse.clientHeight + 1 || verse.scrollWidth > verse.clientWidth + 1 };
            });
            assert.ok(geometry.font >= 12 && geometry.font <= 18 && geometry.font < geometry.verseFont, `${experience} ${sid} ${language} ${layout} reference size: ${JSON.stringify(geometry)}`);
            assert.equal(geometry.clipped, false, `${experience} ${sid} ${language} ${layout} is clipped: ${JSON.stringify(geometry)}`);
            if (process.env.MYGITA_REFERENCE_SCREENSHOTS && language === 'en') {
              fs.mkdirSync(process.env.MYGITA_REFERENCE_SCREENSHOTS, { recursive: true });
              await page.screenshot({ path: path.join(process.env.MYGITA_REFERENCE_SCREENSHOTS, `${experience}-${sid}-${layout}.png`) });
            }
          }
        }
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    if (referenceRows.length) {
    const referenceRow = referenceRows[0];
    const referenceText = referenceRow.source.shloka.split('\n')[0].trim();
    await page.evaluate(({ pid, row }) => new Promise((resolve, reject) => {
      const request = indexedDB.open('gitaverse-profiles');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('diksoochiEngagement', 'readwrite');
        tx.objectStore('diksoochiEngagement').put({ key: `${pid}:gita-chant:${row.sid}`, pid, experience: 'gita-chant', sid: row.sid, chapter: row.cid, firstMeaningfulAt: new Date().toISOString(), lastMeaningfulAt: new Date().toISOString(), meaningfulVisitCount: 1, maxEngagementSeconds: 10 });
        tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => reject(tx.error);
      };
    }), { pid: PRIMARY_PID, row: { sid: referenceRow.sid, cid: referenceRow.cid } });
    await page.keyboard.press('a');
    await page.locator('#diksoochi').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Details' }).click();
    const legacyReference = page.locator(`.journey-table-row[data-journey-sid="${referenceRow.sid}"]`).first();
    await legacyReference.waitFor();
    assert.match(await legacyReference.innerText(), /Not recorded/, 'an old row does not guess a source book');
    assert.ok(!(await legacyReference.innerText()).includes(referenceText));
    } else console.log('NOT EXERCISED: no shared verse has a source reference');

    assert.ok(mockedAudioRequests > 0, 'browser regression must exercise canonical remote audio URLs through its deterministic fixture');
    assert.deepEqual(errors, [], 'browser console/page errors');
    const obsoleteLocalMediaProbes = notFoundResponses.filter((url) => /^http:\/\/127\.0\.0\.1:\d+\/image\/bhagavad-gita\//.test(url));
    assert.ok(obsoleteLocalMediaProbes.length <= 1, 'at most one pre-render local availability probe may occur');
    assert.deepEqual(notFoundResponses.filter((url) => !obsoleteLocalMediaProbes.includes(url)), missingIllustrationResponses, 'only planned missing illustrations may produce other 404 responses');
    await page.goto(`${base}/player.html?play=gita-700&sid=${encodeURIComponent(primaryRow.sid)}&pid=${PRIMARY_PID}`, { waitUntil: 'networkidle' });
    await page.locator('#sid-label').waitFor();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
      }
    });
    await page.reload({ waitUntil: 'networkidle' });
    if (await page.locator('#profile-selection').isVisible()) {
      await page.locator('.profile-select').filter({ hasText: 'Regression Profile' }).click();
    }
    await page.locator('#sid-label').waitFor();
    await closeServer(server);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#profile-selection').waitFor({ state: 'visible' });
    await page.locator('.profile-select').filter({ hasText: 'Regression Profile' }).click();
    await page.locator('#sid-label').waitFor();
    assert.equal(await page.locator('#sid-label').innerText(), primaryRow.sid);
    console.log('PASS: collection player browser parity, playback-only media selection, profiles, file mode, mobile layout/swipe, resume, and offline reload');
  } catch (error) {
    if (activeScenario) { activeScenario.status = 'fail'; activeScenario.reason = error.message; }
    throw error;
  } finally {
    if (reportDir) {
      let revision = null, dirty = null;
      try {
        revision = execFileSync('git', ['-C', mediaRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
        dirty = Boolean(execFileSync('git', ['-C', mediaRoot, 'status', '--porcelain'], { encoding: 'utf8' }).trim());
      } catch { /* Unversioned Media can be tested but cannot be matched to a clean commit. */ }
      fs.mkdirSync(reportDir, { recursive: true });
      fs.writeFileSync(path.join(reportDir, 'gita-browser-coverage.json'), JSON.stringify({ revision, dirty, results: coverageResults }, null, 2) + '\n');
    }
    await context.close();
    await browser.close();
    await closeServer(server);
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
