const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const { resolveMediaRoot } = require('../../../../engine/tests/browser/media-root.cjs');

const productRoot = path.resolve(__dirname, '../..');
const engineRoot = process.env.VERSES_ENGINE_ROOT || path.resolve(productRoot, '../../engine');
const mediaRoot = resolveMediaRoot(process.env.MYGITA_MEDIA_ROOT, path.resolve(productRoot, '../../../media'));
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const forbiddenIndicMarks = /[\u0900-\u097f\u1cd0-\u1cff\ua8e0-\ua8ff]/u;
const latinSvaraMarks = /[\u030d\u030e\u0331]/u;
const indicSvaraMarks = /[\u0951\u0952\u1cda]/u;

async function createProfile(page) {
  await page.evaluate(() => { window.__MYGITA_TEST_PROFILE_NAMES['GJ-0000-0001'] = 'Sukta Regression'; });
  await page.locator('#profile-attach-id').fill('GJ-0000-0001');
  await page.getByRole('button', { name: 'Continue' }).click();
}

async function assertSid(page, sid) {
  if (await page.locator('#sid-label').innerText() !== sid) {
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('g');
    await page.locator('#goto-overlay').waitFor();
    await page.locator('#goto-input').fill(sid);
    await page.locator('#goto-form').press('Enter');
  }
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.verse-chant-text')).every((element) => element.dataset.fitCap));
  const english = page.locator('.verse-chant-text[lang="en"]');
  const text = await english.innerText();
  assert.equal(forbiddenIndicMarks.test(text), false, `${sid} English must not contain Indic marks`);
  assert.equal(latinSvaraMarks.test(text), true, `${sid} English must retain Latin svara marks`);
  assert.equal(await english.evaluate((element) => element.classList.contains('has-vedic-marks')), true);
  const type = await english.evaluate((element) => ({
    fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
    lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight)
  }));
  assert.ok(type.lineHeight / type.fontSize >= 1.65, `${sid} tone marks need generous line height`);
  const kannada = page.locator('.verse-chant-text[lang="kn"]');
  const kannadaText = await kannada.innerText();
  assert.equal(indicSvaraMarks.test(kannadaText), true, `${sid} Kannada must retain Vedic svara marks`);
  assert.match(await kannada.evaluate((element) => getComputedStyle(element).fontFamily), /^"?Gitaverse Noto Sans Kannada"?/, `${sid} Kannada and its Vedic marks must use the same primary face`);
  const kannadaVedicSample = 'ಕ॑ಕ॒ಕ᳚';
  await page.evaluate((text) => document.fonts.load('16px "Gitaverse Noto Sans Kannada"', text), kannadaVedicSample);
  assert.equal(await page.evaluate((text) => document.fonts.check('16px "Gitaverse Noto Sans Kannada"', text), kannadaVedicSample), true, `${sid} Kannada face must cover Kannada letters and Vedic marks`);
  const geometry = await page.locator('.verse-chant-panel').evaluateAll((panels) => panels.map((panel) => ({
    scrollWidth: panel.scrollWidth, clientWidth: panel.clientWidth,
    scrollHeight: panel.scrollHeight, clientHeight: panel.clientHeight
  })));
  geometry.forEach((box) => {
    assert.ok(box.scrollWidth <= box.clientWidth + 1, `${sid} panel width`);
    assert.ok(box.scrollHeight <= box.clientHeight + 1, `${sid} panel height`);
  });
  const alignments = await page.locator('.verse-chant-text').evaluateAll((elements) =>
    elements.map((element) => getComputedStyle(element).textAlign));
  assert.deepEqual(alignments, ['left', 'left', 'left'], `${sid} must use consistent left alignment`);
}

async function assertLongLineFixture(page, label) {
  const text = page.locator('.verse-chant-text[lang="sa"]');
  await text.evaluate((element) => {
    const lines = [
      'ॐ गणानां त्वा गणपतिं हवामहे',
      'कविं कवीनामुपमश्रवस्तमम्',
      'ज्येष्ठराजं ब्रह्मणां ब्रह्मणस्पत',
      'त्वं ब्रह्मा त्वं विष्णुः त्वं रुद्रः त्वम् इन्द्रः त्वम् अग्निः त्वं वायुः त्वं सूर्यः ॥'
    ];
    element.replaceChildren(...lines.map((value, index) => {
      const line = document.createElement('span');
      line.className = 'verse-chant-line';
      line.dataset.sourceLine = String(index);
      line.textContent = value;
      return line;
    }));
    element.dataset.noWrapFitSize = '';
    element.dataset.wrappedFitSize = '';
    window.dispatchEvent(new Event('resize'));
  });
  await page.waitForFunction(() => {
    const element = document.querySelector('.verse-chant-text[lang="sa"]');
    return element?.dataset.wrapped === 'true' && Number(element.dataset.wrappedFitSize) > 0;
  });
  const result = await text.evaluate((element) => {
    const line = element.querySelector('.verse-chant-line');
    const panel = element.parentElement;
    return {
      noWrap: Number(element.dataset.noWrapFitSize),
      wrapped: Number(element.dataset.wrappedFitSize),
      fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
      textAlign: getComputedStyle(element).textAlign,
      wordBreak: getComputedStyle(line).wordBreak,
      overflowWrap: getComputedStyle(line).overflowWrap,
      fitsHeight: element.scrollHeight <= panel.clientHeight - parseFloat(getComputedStyle(panel).paddingTop) - parseFloat(getComputedStyle(panel).paddingBottom) + 1
    };
  });
  assert.ok(result.noWrap > 0, `${label} fixture must have a measurable no-wrap candidate`);
  assert.ok(result.wrapped >= result.noWrap * 1.25, `${label} wrapped size must improve by at least 25%`);
  assert.ok(result.fontSize >= result.noWrap * 1.25, `${label} rendered size must use the wrapped candidate`);
  assert.equal(result.textAlign, 'left');
  assert.equal(result.wordBreak, 'normal');
  assert.equal(result.overflowWrap, 'normal');
  assert.equal(result.fitsHeight, true, `${label} fixture must fit the panel height`);
}

async function runCollection(browser, item, sids, peers, chapterCount) {
  const collection = item.book;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => {
    window.__MYGITA_TEST_PROFILE_NAMES = {};
    window.__MYGITA_PROFILE_API__ = { async getSession() { return { ok: true, profileIds: [] }; }, async getProfile(profileId) { return { ok: true, profile: { profileId, fields: { name: window.__MYGITA_TEST_PROFILE_NAMES[profileId] || profileId, preferred_language: 'English' } } }; }, async verifyProfile(profileId) { return this.getProfile(profileId); }, async forgetSession() { return { ok: true }; }, async renderVerificationTurnstile() { return { token: async () => 'test-token', reset() {} }; } };
  });
  context.setDefaultTimeout(15000);
  const page = await context.newPage();
  const runtimeErrors = [];
  page.on('pageerror', (error) => runtimeErrors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') runtimeErrors.push(message.text()); });
  try {
    const params = new URLSearchParams({ product: item.productId, play: item.experience, collection, sid: sids[0], lang: 'en' });
    await page.goto(pathToFileURL(path.resolve(engineRoot, '../index.html')).href + `?${params}`, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.locator('#distribution-chooser').isHidden(), true, 'file mode embeds stable product configuration');
    await page.locator('#profile-setup').waitFor({ state: 'visible' });
    await createProfile(page);
    await page.locator('#home-collections-input').setInputFiles(mediaRoot);
    try {
      await page.locator('.verse-chant-panels').waitFor();
    } catch (error) {
      const visible = await page.locator('body > section:not([hidden]), body > main:not([hidden]), #app:not([hidden]), #profile-setup:not([hidden]), #diksoochi:not([hidden]), #error-view:not([hidden])').evaluateAll((elements) => elements.map((element) => `${element.id || element.tagName}:${element.textContent.trim().slice(0, 160)}`));
      throw new Error(`${collection} did not open: ${visible.join(' | ')}; runtime errors: ${runtimeErrors.join(' | ')}`, { cause: error });
    }
    assert.deepEqual(await page.locator('html').evaluate((element) => ({ source: element.dataset.contentSource, book: element.dataset.contentBook })), { source: 'media-book', book: collection });
    assert.equal(await page.locator('[data-app-name]').first().innerText(), 'MyGita');
    if (peers.length > 1 && collection === peers[0].book) {
      const other = peers[1].book;
      assert.equal(await page.locator('#collection-trigger').isVisible(), true, 'multiple collections expose the shared collection pill');
      assert.equal(await page.locator('#chapter-trigger').isVisible(), chapterCount > 1, 'the chapter pill follows the current chapter registry');
      await page.keyboard.press('b');
      assert.equal(await page.locator('#collections-overlay').isVisible(), true, 'B opens the collection chooser');
      assert.equal(await page.locator('.collection-button').count(), peers.length);
      await page.locator(`.collection-button[data-collection-id="${other}"]`).click();
      await page.locator('.verse-chant-panels').waitFor();
      assert.equal(new URL(page.url()).searchParams.get('collection'), other);
      assert.ok(await page.locator('#collection-title').innerText());
      assert.ok(await page.locator('#collection-trigger').getAttribute('aria-label'));
      assert.equal(await page.locator('.topbar-profile-pill').innerText(), 'S', 'the top-bar profile pill uses one initial');
      const header = await page.locator('.topbar').evaluate((topbar) => {
        const left = topbar.querySelector('.topbar-left').getBoundingClientRect();
        const sid = topbar.querySelector('.shloka-position').getBoundingClientRect();
        const right = topbar.querySelector('.top-actions').getBoundingClientRect();
        const box = topbar.getBoundingClientRect();
        return { left: left.left, sidCenter: sid.left + sid.width / 2, right: right.right, center: box.left + box.width / 2, boxLeft: box.left, boxRight: box.right };
      });
      assert.ok(Math.abs(header.sidCenter - header.center) < 2, `SID stays geometrically centered: ${JSON.stringify(header)}`);
      assert.ok(header.left - header.boxLeft < 24, 'collection and chapter group stays left aligned');
      assert.ok(header.boxRight - header.right < 24, 'menu and profile group stays right aligned');
      await page.keyboard.press('b');
      await page.locator(`.collection-button[data-collection-id="${collection}"]`).click();
      await page.waitForFunction((id) => new URL(location.href).searchParams.get('collection') === id, collection);
      await page.locator('.verse-chant-panels').waitFor();
    }
    for (const [index, sid] of sids.entries()) {
      await assertSid(page, sid);
    }
    await assertLongLineFixture(page, `${collection} desktop`);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const sid of sids) await assertSid(page, sid);
    await assertLongLineFixture(page, `${collection} mobile`);
  } finally {
    await context.close();
  }
}

(async () => {
  const reportDir = process.env.MYGITA_REGRESSION_REPORT && path.resolve(process.env.MYGITA_REGRESSION_REPORT);
  if (reportDir) fs.rmSync(path.join(reportDir, 'vedic-browser-coverage.json'), { force: true });
  const results = [];
  const options = { headless: true };
  if (fs.existsSync(chromePath)) options.executablePath = chromePath;
  const browser = await chromium.launch(options);
  try {
    const { discoverExperiences, RegressionMediaSource } = await import('../../../../engine/scripts/regression-index.mjs');
    const mediaSource = new RegressionMediaSource(mediaRoot);
    const cases = (await discoverExperiences()).filter((item) => item.config.renderer === 'verse-chant');
    for (const item of cases) {
      const result = { product: item.productId, experience: item.experience, book: item.book, scenario: 'Vedic marks UI', status: 'not exercised' };
      results.push(result);
      const manifest = await mediaSource.loadBook(item.book);
      const master = manifest.runtime_view?.verses?.masters?.en;
      const kannadaMaster = manifest.runtime_view?.verses?.masters?.kn;
      if (!master || !kannadaMaster) { result.reason = 'English and Kannada masters are not both present'; console.log(`NOT EXERCISED: ${item.experience}/${item.book} needs English and Kannada masters`); continue; }
      const parse = (text) => {
        const [header, ...lines] = text.trim().split(/\r?\n/);
        const columns = header.split('#');
        return lines.map((line) => Object.fromEntries(line.split('#').map((value, index) => [columns[index], value])));
      };
      const rows = parse(await mediaSource.readText(master));
      const kannada = new Map(parse(await mediaSource.readText(kannadaMaster)).map((row) => [row.sid, row]));
      const sids = rows.filter((row) => latinSvaraMarks.test(row.transliteration || '') && indicSvaraMarks.test(kannada.get(row.sid)?.transliteration || '')).slice(0, 2).map((row) => row.sid);
      if (!sids.length) { result.reason = 'No matching English and Kannada svara example'; console.log(`NOT EXERCISED: ${item.experience}/${item.book} has no matching English and Kannada svara example`); continue; }
      const chapterCount = (await mediaSource.readText(manifest.chapters.structural)).trim().split(/\r?\n/).length - 1;
      result.example = sids.join(', ');
      try {
        await runCollection(browser, item, sids, cases.filter((candidate) => candidate.experience === item.experience && candidate.productId === item.productId), chapterCount);
        result.status = 'pass';
      } catch (error) { result.status = 'fail'; result.reason = error.message; throw error; }
    }
  } finally {
    await browser.close();
    if (reportDir) {
      let revision = null, dirty = null;
      try {
        revision = execFileSync('git', ['-C', mediaRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
        dirty = Boolean(execFileSync('git', ['-C', mediaRoot, 'status', '--porcelain'], { encoding: 'utf8' }).trim());
      } catch { /* Unversioned Media cannot be matched to a clean commit. */ }
      fs.mkdirSync(reportDir, { recursive: true });
      fs.writeFileSync(path.join(reportDir, 'vedic-browser-coverage.json'), JSON.stringify({ revision, dirty, results }, null, 2) + '\n');
    }
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
