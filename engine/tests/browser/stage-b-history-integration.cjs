const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async function checkStageBHistory({ page, context, base, cases, mediaRoot }) {
  const gita = cases.find((item) => item.productId === 'bhagavad-gita' && item.book === 'bhagavad-gita' && item.experience === 'gita-700');
  const sukta = cases.find((item) => item.productId === 'sukta' && item.book === 'purusha-sukta' && item.experience === 'sukta-chant');
  if (!gita || !sukta) { console.log('NOT EXERCISED: Stage B mixed-book examples are absent from Media'); return; }
  await page.goto(`${base}?product=bhagavad-gita&view=diksoochi`, { waitUntil:'networkidle' });
  await page.locator('#diksoochi').waitFor();
  const seed = await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('gitaverse-profiles');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result; const tx = db.transaction(['profiles','settings','resumePoints','diksoochiEngagement'], 'readwrite');
      const profiles = tx.objectStore('profiles'); const settings = tx.objectStore('settings');
      const getDefault = settings.get('defaultPid'); let pid;
      getDefault.onsuccess = () => {
        pid = getDefault.result?.value; const getProfile = profiles.get(pid);
        getProfile.onsuccess = () => {
          const profile = getProfile.result; if (!profile) { tx.abort(); return; }
          profile.contentLanguage = 'kn'; profiles.put(profile);
          const history = tx.objectStore('diksoochiEngagement');
          const prefix = `s25b:eng:${typeof pid === 'number' ? 'n' : 's'}~${encodeURIComponent(String(pid))}:`;
          const baseRow = {profileId:pid,profileCreatedAt:profile.createdAt,chapter:'1',meaningfulVisitCount:1,maxEngagementSeconds:10,lastMeaningfulAt:'2026-01-02T00:00:00.000Z'};
          history.put({key:`${pid}:gita-700:1.1`,pid,experience:'gita-700',sid:'1.1',chapter:'1',meaningfulVisitCount:1,maxEngagementSeconds:10,lastMeaningfulAt:'2026-01-01T00:00:00.000Z'});
          history.put({key:`${pid}:sukta-chant:1.1`,pid,experience:'sukta-chant',sid:'1.1',chapter:'1',meaningfulVisitCount:1,maxEngagementSeconds:10,lastMeaningfulAt:'2026-01-01T00:00:00.000Z'});
          history.put({...baseRow,key:`${prefix}bhagavad-gita:bhagavad-gita:gita-700:1.1`,productId:'bhagavad-gita',bookId:'bhagavad-gita',experienceId:'gita-700',sid:'1.1'});
          history.put({...baseRow,key:`${prefix}sukta:purusha-sukta:sukta-chant:1.1`,productId:'sukta',bookId:'purusha-sukta',experienceId:'sukta-chant',sid:'1.1'});
          history.put({...baseRow,key:`${prefix}sukta:ganesha-atharva:sukta-chant:1.1`,productId:'sukta',bookId:'ganesha-atharva',experienceId:'sukta-chant',sid:'1.1'});
          tx.objectStore('resumePoints').put({pid,view:'home',savedAt:'2099-01-02T00:00:00.000Z',lastExperience:{experience:'sukta-chant',sid:'1.1',savedAt:'2099-01-02T00:00:00.000Z'},s25b:{last:{product:'bhagavad-gita',book:'bhagavad-gita',experience:'gita-700',sid:'1.1',savedAt:'2099-01-01T00:00:00.000Z'},lastView:{value:'home',savedAt:'2099-01-02T00:00:00.000Z'}}});
        };
      };
      tx.oncomplete = () => { db.close(); resolve({pid}); }; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error('seed failed'));
    };
  }));
  assert.ok(seed.pid);
  await page.reload({ waitUntil:'networkidle' }); await page.locator('#diksoochi').waitFor();
  await page.locator('[data-product-id="bhagavad-gita"]').click();
  await page.getByRole('button', {name:'Details'}).click();
  const rows = page.locator('#journey-table-body .journey-table-row');
  await rows.first().waitFor({state:'attached'});
  assert.ok(await rows.count() >= 2);
  const legacy = rows.filter({hasText:'Not recorded'}).filter({hasText:'1.1'}).first();
  const present = page.locator('#journey-table-body .journey-table-row[data-journey-key^="s25b:eng:"]').filter({hasText:'1.1'}).first();
  assert.equal(await legacy.isVisible(), true); assert.equal(await present.isVisible(), true);
  await rows.first().focus(); const firstKey = await rows.first().getAttribute('data-journey-key');
  await page.keyboard.press('ArrowDown'); const focusedKey = await page.evaluate(() => document.activeElement?.dataset.journeyKey);
  assert.notEqual(focusedKey, firstKey, 'arrow keys move between distinct history rows');
  await page.getByRole('button', {name:'Card view'}).click();
  assert.equal(await page.locator('#journey-cards [data-journey-key]').evaluateAll((items, key) => items.find((item) => item.dataset.journeyKey === key)?.tabIndex, focusedKey), 0, 'switching views preserves the selected row');
  await page.locator('#journey-cards [data-journey-key][tabindex="0"]').focus();
  await page.keyboard.press('ArrowRight');
  assert.notEqual(await page.evaluate(() => document.activeElement?.dataset.journeyKey), focusedKey, 'arrow keys move between cards');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.journeyKey), focusedKey);
  const oldCard = page.locator('#journey-cards .journey-card').filter({hasText:'Not recorded'}).filter({hasText:'gita-700'}).first();
  await oldCard.click();
  assert.equal(await oldCard.locator('.journey-identity').isVisible(), true, 'old Gita remains explicitly unattributed when expanded');
  await oldCard.click();
  await page.getByRole('button', {name:'Table view'}).click();

  const legacyKey = await legacy.getAttribute('data-journey-key');
  const getLegacy = () => page.evaluate((key) => new Promise((resolve, reject) => { const request = indexedDB.open('gitaverse-profiles'); request.onerror = () => reject(request.error); request.onsuccess = () => { const db = request.result; const get = db.transaction('diksoochiEngagement').objectStore('diksoochiEngagement').get(key); get.onsuccess = () => { db.close(); resolve(get.result); }; }; }), legacyKey);
  const originalLegacy = await getLegacy();
  await legacy.click(); assert.equal(await legacy.getAttribute('aria-expanded'), 'true');
  await page.waitForFunction(() => [...document.querySelectorAll('#journey-table-body [data-journey-detail]:not([hidden]) .journey-expanded-shloka')].some((node) => node.textContent !== '—'));
  const oldDetail = page.locator('#journey-table-body [data-journey-detail]:not([hidden])');
  assert.ok((await oldDetail.locator('.journey-expanded-meaning').innerText()).trim().length > 1, 'old Gita row shows its meaning without attributing the book');
  const meaningFor = (lang) => { const lines = fs.readFileSync(path.join(mediaRoot, 'book/bhagavad-gita/verses', `master_${lang}.csv`), 'utf8').split(/\r?\n/); return lines.find((line) => line.startsWith('1#1#1.1#')).split('#')[4]; };
  assert.equal((await oldDetail.locator('.journey-expanded-meaning').innerText()).trim(), meaningFor('kn'), 'old Gita uses Kannada meaning');
  await page.evaluate(() => sessionStorage.setItem('__TEST_EMPTY_KN_MEANING__','1'));
  await legacy.click(); await legacy.click();
  await page.waitForFunction((expected) => [...document.querySelectorAll('#journey-table-body [data-journey-detail]:not([hidden]) .journey-expanded-meaning')].some((node) => node.textContent === expected && node.lang === 'en'), meaningFor('en'));
  await page.evaluate(() => sessionStorage.removeItem('__TEST_EMPTY_KN_MEANING__'));
  assert.deepEqual(await getLegacy(), originalLegacy, 'displaying old Gita text does not change the historical row');

  const openIcon = oldDetail.getByRole('button', {name:'Open verse'});
  assert.equal(await openIcon.locator('svg').count(), 1, 'opening a verse uses an accessible icon');
  assert.equal((await openIcon.innerText()).trim(), '', 'open action has no visible text');
  assert.equal(await present.getAttribute('aria-expanded'), 'false', 'same SID does not expand another row');
  await present.click(); assert.equal(await page.locator('#journey-table-body [data-journey-detail]:not([hidden]) .journey-expanded-meaning').count(), 1); await page.waitForFunction(() => [...document.querySelectorAll('#journey-table-body [data-journey-detail]:not([hidden]) .journey-expanded-shloka')].some((node) => node.textContent !== '—'));
  await page.getByRole('button', {name:'← Back'}).click();
  assert.equal(await page.locator('#continue-journey-link').getAttribute('data-experience'), 'sukta-chant');
  await page.locator('#continue-journey-link').click();
  const dialog = page.getByRole('dialog', {name:'Choose a book'}); await dialog.waitFor();
  await dialog.getByRole('button', {name:'Cancel'}).click(); assert.equal(await page.locator('#diksoochi').isVisible(), true);
  await page.locator('#continue-journey-link').click(); await dialog.waitFor();
  await dialog.locator('[data-book-id="purusha-sukta"]').click();
  await page.locator('#sid-label').waitFor(); assert.equal(await page.locator('html').getAttribute('data-content-book'), 'purusha-sukta');
  await page.waitForFunction(() => document.documentElement.dataset.contentHydrating === 'false');
  await page.keyboard.press('a'); await page.locator('#diksoochi').waitFor();
  assert.equal(new URL(await page.locator('#continue-journey-link').getAttribute('href'), base).searchParams.get('collection'), 'purusha-sukta', 'Continue links retain the saved book');
  await page.getByRole('button', {name:'Details'}).click();
  for (const book of ['ganesha-atharva','purusha-sukta']) {
    const entry = page.locator(`#journey-table-body .journey-table-row[data-journey-key*=":${book}:"]`).filter({hasText:'1.1'}).first();
    await entry.click();
    const source = fs.readFileSync(path.join(mediaRoot,'book',book,'verses/master_sa.csv'),'utf8').split(/\r?\n/).find((line) => line.startsWith('1#1#1.1#')).split('#')[4].replaceAll('\\n','\n');
    await page.waitForFunction((expected) => [...document.querySelectorAll('#journey-table-body [data-journey-detail]:not([hidden]) .journey-expanded-shloka')].some((node) => node.textContent.startsWith(expected.slice(0, 12))), source);
    assert.equal((await page.locator('#journey-table-body [data-journey-detail]:not([hidden]) .journey-expanded-meaning').innerText()).trim(), '—', 'missing meaning leaves the Sanskrit visible');
  }
  const unknownSukta = page.locator('#journey-table-body .journey-table-row').filter({hasText:'Not recorded'}).filter({hasText:'sukta-chant'}).first();
  await unknownSukta.click();
  assert.equal((await page.locator('#journey-table-body [data-journey-detail]:not([hidden]) .journey-expanded-shloka').innerText()).trim(), '—', 'old Sukta does not guess the book');
  await page.getByRole('button', {name:'← Back'}).click();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, {once:true})); });
  await context.setOffline(true);
  try {
    await page.reload({waitUntil:'domcontentloaded'}); await page.locator('#diksoochi').waitFor();
    await page.getByRole('button', {name:'Details'}).click();
    await page.locator('#journey-table-body .journey-table-row').first().waitFor({state:'attached'});
    assert.ok(await page.locator('#journey-table-body .journey-table-row').count() >= 2, 'mixed history is available offline');
    const offlineSukta = page.locator('#journey-table-body .journey-table-row[data-journey-key*=":purusha-sukta:"]').first();
    await offlineSukta.click();
    await page.waitForFunction(() => [...document.querySelectorAll('#journey-table-body [data-journey-detail]:not([hidden]) .journey-expanded-shloka')].some((node) => node.textContent !== '—'));
    const offlineText = await page.locator('#journey-table-body [data-journey-detail]:not([hidden]) .journey-expanded-shloka').textContent();
    assert.notEqual(offlineText, 'Verse text is unavailable.', 'cached book text opens offline');
    const offlineLegacy = page.locator('#journey-table-body .journey-table-row').filter({hasText:'Not recorded'}).filter({hasText:'gita-700'}).first();
    await offlineLegacy.click();
    await page.locator('#journey-table-body [data-journey-detail]:not([hidden])').getByRole('button', {name:'Open verse'}).click();
    await page.locator('#sid-label').waitFor();
    assert.equal(await page.locator('html').getAttribute('data-content-book'), 'bhagavad-gita', 'legacy Gita opens its own cached book offline');
    assert.equal((await page.locator('#sid-label').innerText()).trim(), '1.1');
  } finally { await context.setOffline(false); }

  for (const [product, book, experience, sid] of [
    ['bhagavad-gita','bhagavad-gita','gita-700','2.47'],
    ['sukta','ganesha-atharva','sukta-chant','1.1']
  ]) {
    await page.goto(`${base}?product=${product}&play=${experience}&collection=${book}&sid=${sid}`, {waitUntil:'domcontentloaded'});
    await page.waitForFunction((expected) => document.querySelector('#sid-label')?.textContent.trim() === expected && document.documentElement.dataset.contentHydrating === 'false', sid);
    const originalUrl = page.url();
    await page.evaluate(() => { window.__TEST_BLOCKED_REGISTRIES__ = 0; sessionStorage.setItem('__TEST_BLOCK_PURUSHA_REGISTRY__', '1'); });
    await page.keyboard.press('j'); await page.locator('#journey-details').waitFor({state:'visible'});
    const oldSukta = page.locator('#journey-table-body .journey-table-row').filter({hasText:'Not recorded'}).filter({hasText:'sukta-chant'}).first();
    await oldSukta.click();
    await page.locator('#journey-table-body [data-journey-detail]:not([hidden])').getByRole('button', {name:'Open verse'}).click();
    const bookDialog = page.getByRole('dialog', {name:'Choose a book'}); await bookDialog.waitFor();
    await bookDialog.locator('[data-book-id="purusha-sukta"]').click();
    await page.locator('#pwa-status-notice').waitFor({state:'visible'});
    assert.ok(await page.evaluate(() => window.__TEST_BLOCKED_REGISTRIES__ > 0), 'the target registry load actually failed');
    assert.equal(await page.locator('#journey-details').isVisible(), true, 'failed destination leaves journey open');
    assert.equal(page.url(), originalUrl, 'failed destination preserves the reader address');
    await page.getByRole('button', {name:'← Back'}).click();
    assert.equal((await page.locator('#sid-label').innerText()).trim(), sid, 'Back returns to the original verse');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction((previous) => document.querySelector('#sid-label')?.textContent.trim() !== previous, sid);
    assert.equal(new URL(page.url()).searchParams.get('play'), experience, 'next verse keeps the original experience');
    await page.evaluate(() => sessionStorage.removeItem('__TEST_BLOCK_PURUSHA_REGISTRY__'));
  }

  const setSaved = async (position, view) => page.evaluate(({pid, position, view}) => new Promise((resolve, reject) => {
    const request = indexedDB.open('gitaverse-profiles'); request.onerror = () => reject(request.error);
    request.onsuccess = () => { const db = request.result; const tx = db.transaction(['resumePoints','settings'],'readwrite'); const store = tx.objectStore('resumePoints'); const get = store.get(pid);
      get.onsuccess = () => { const row = get.result || {pid}; const savedAt = '2199-01-01T00:00:00.000Z'; row.s25b = {...row.s25b,last:{...position,savedAt},lastView:{value:view,savedAt}}; store.put(row); };
      tx.objectStore('settings').put({key:`selectedProduct:${pid}`,value:position.product}); tx.oncomplete = () => {db.close();resolve();}; tx.onerror = () => reject(tx.error); };
  }), {pid:seed.pid, position, view});
  await setSaved({product:'bhagavad-gita',book:'bhagavad-gita',experience:'gita-yoga',sid:'6.5',language:'en'},'experience');
  await page.waitForFunction(() => Object.keys(localStorage).some((key) => key.includes('stage-a-config:')));
  await page.evaluate(() => sessionStorage.setItem('__TEST_HOLD_MEDIA_CATALOG__','1'));
  await page.goto(base, {waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => typeof window.__TEST_RELEASE_MEDIA_CATALOG__ === 'function');
  await page.waitForFunction(() => document.querySelector('#sid-label')?.textContent.trim() === '6.5', null, {timeout:5000});
  assert.equal(await page.locator('#app').isVisible(), true, 'saved verse opens from validated configuration while the catalog request is pending');
  await page.evaluate(() => window.__TEST_RELEASE_MEDIA_CATALOG__());
  await page.keyboard.press('a'); await page.locator('#diksoochi').waitFor();
  await setSaved({product:'bhagavad-gita',book:'bhagavad-gita',experience:'gita-yoga',sid:'6.5',language:'en'},'experience');
  await page.evaluate(() => { sessionStorage.setItem('__TEST_HOLD_GITA_CORE__','1'); sessionStorage.setItem('__TEST_HOLD_YOGA_AUDIO__','1'); });
  await page.goto(base, {waitUntil:'domcontentloaded'});
  await page.locator('#loading').waitFor({state:'visible'});
  await page.waitForFunction(() => typeof window.__TEST_RELEASE_GITA_CORE__ === 'function');
  await page.evaluate(() => window.__TEST_RELEASE_GITA_CORE__());
  await page.waitForFunction(() => document.querySelector('#sid-label')?.textContent.trim() === '6.5');
  await page.waitForFunction(() => typeof window.__TEST_RELEASE_YOGA_AUDIO__ === 'function');
  assert.equal(await page.locator('#app').isVisible(), true, 'core opens before optional audio finishes');
  await page.keyboard.press('a'); await page.locator('#diksoochi').waitFor();
  await page.locator('#gita-700-link').click(); await page.locator('#experience-detail-action').click();
  await page.locator('#sid-label').waitFor({state:'visible'});
  await page.evaluate(() => window.__TEST_RELEASE_YOGA_AUDIO__()); await page.waitForTimeout(300);
  assert.equal(new URL(page.url()).searchParams.get('play'), 'gita-700', 'late startup extras do not replace the later choice');
  await page.keyboard.press('a'); await page.locator('#diksoochi').waitFor();
  await setSaved({product:'bhagavad-gita',book:'bhagavad-gita',experience:'gita-yoga',sid:'6.5',language:'en'},'experience');
  await page.evaluate(() => { sessionStorage.setItem('__TEST_HOLD_GITA_CORE__','1'); sessionStorage.setItem('__TEST_FAIL_YOGA_AUDIO__','1'); });
  await page.goto(base, {waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => typeof window.__TEST_RELEASE_GITA_CORE__ === 'function');
  await page.waitForTimeout(300); await page.evaluate(() => window.__TEST_RELEASE_GITA_CORE__());
  await page.waitForFunction(() => document.querySelector('#sid-label')?.textContent.trim() === '6.5');
  await page.evaluate(() => sessionStorage.removeItem('__TEST_FAIL_YOGA_AUDIO__'));
  assert.equal(await page.locator('#app').isVisible(), true, 'an immediate optional-audio failure does not prevent the core verse');
  assert.equal(await page.locator('#play-button').isDisabled(), true, 'missing optional audio leaves playback unavailable');
  await page.keyboard.press('a'); await page.locator('#diksoochi').waitFor();
  for (const visit of ['goto', 'journey', 'home']) {
    await setSaved({product:'bhagavad-gita',book:'bhagavad-gita',experience:'gita-yoga',sid:'6.5',language:'en'},'experience');
    await page.evaluate(() => sessionStorage.setItem('__TEST_HOLD_YOGA_AUDIO_SUCCESS__','1'));
    await page.goto(base, {waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => document.querySelector('#sid-label')?.textContent.trim() === '6.5');
    await page.waitForFunction(() => typeof window.__TEST_RELEASE_YOGA_AUDIO_SUCCESS__ === 'function');
    assert.equal(await page.locator('html').getAttribute('data-content-hydrating'), 'true');
    if (visit === 'goto') {
      await page.keyboard.press('g'); await page.locator('#goto-overlay').waitFor({state:'visible'});
      await page.keyboard.press('Escape'); await page.locator('#goto-overlay').waitFor({state:'hidden'});
    } else if (visit === 'journey') {
      await page.keyboard.press('j'); await page.locator('#journey-details').waitFor({state:'visible'});
      await page.getByRole('button', {name:'← Back'}).click(); await page.locator('#app').waitFor({state:'visible'});
    } else {
      await page.keyboard.press('a'); await page.locator('#diksoochi').waitFor({state:'visible'});
    }
    const addressBeforeHydration = page.url();
    await page.evaluate(() => window.__TEST_RELEASE_YOGA_AUDIO_SUCCESS__());
    await page.waitForFunction(() => document.documentElement.dataset.contentHydrating === 'false', null, {timeout:4000});
    if (visit === 'home') {
      assert.equal(page.url(), addressBeforeHydration, 'background hydration does not alter the Home address');
      await page.locator('#gita-yoga-link').click(); await page.locator('#experience-detail-action').click();
      await page.locator('#app').waitFor({state:'visible'});
    }
    assert.equal(await page.locator('#play-button').isEnabled(), true, `${visit}: audio is available after hydration`);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('#sid-label')?.textContent.trim() === '6.6');
    assert.equal(await page.locator('#play-button').isEnabled(), true, `${visit}: next verse retains audio`);
    await page.keyboard.press('a'); await page.locator('#diksoochi').waitFor();
  }
  const purusha = {product:'sukta',book:'purusha-sukta',experience:'sukta-chant',sid:'1.1',language:'en'};
  await setSaved(purusha,'home'); await page.reload({waitUntil:'domcontentloaded'}); await page.locator('#diksoochi').waitFor();
  await page.evaluate(() => sessionStorage.setItem('__TEST_HOLD_PURUSHA_CORE__','1'));
  await page.locator('#continue-journey-link').click();
  await page.waitForFunction(() => typeof window.__TEST_RELEASE_PURUSHA_CORE__ === 'function');
  assert.equal(await page.locator('#continue-journey-link').getAttribute('aria-busy'), 'true', 'Continue reports loading');
  await page.locator('#continue-journey-link').click();
  await page.waitForFunction(() => window.__TEST_PURUSHA_GATES__?.length === 2);
  await page.evaluate(() => window.__TEST_PURUSHA_GATES__[0]()); await page.waitForTimeout(300);
  assert.equal(await page.locator('#continue-journey-link').getAttribute('aria-busy'), 'true', 'an older completion does not clear a newer loading state');
  await page.locator('[data-product-id="bhagavad-gita"]').click();
  await page.locator('#gita-700-link').click(); await page.locator('#experience-detail-action').click();
  await page.waitForFunction(() => document.documentElement.dataset.contentBook === 'bhagavad-gita' && !document.querySelector('#app').hidden);
  await page.evaluate(() => window.__TEST_RELEASE_PURUSHA_CORE__()); await page.waitForTimeout(300);
  assert.equal(await page.locator('html').getAttribute('data-content-book'),'bhagavad-gita', 'a later experience choice wins');
  await page.evaluate(() => { delete window.__TEST_RELEASE_PURUSHA_CORE__; window.__TEST_PURUSHA_GATES__ = []; sessionStorage.setItem('__TEST_HOLD_PURUSHA_CORE__','1'); });
  await page.keyboard.press('j'); await page.locator('#journey-details').waitFor({state:'visible'});
  const delayedRow = page.locator('#journey-table-body .journey-table-row').filter({hasText:'Not recorded'}).filter({hasText:'sukta-chant'}).first();
  await delayedRow.click();
  const delayedIcon = page.locator('#journey-table-body [data-journey-detail]:not([hidden])').getByRole('button',{name:'Open verse'});
  await delayedIcon.click();
  const delayedDialog = page.getByRole('dialog',{name:'Choose a book'}); await delayedDialog.waitFor();
  await delayedDialog.locator('[data-book-id="purusha-sukta"]').click();
  await page.waitForFunction(() => typeof window.__TEST_RELEASE_PURUSHA_CORE__ === 'function');
  assert.equal(await delayedIcon.getAttribute('aria-busy'),'true','history icon reports loading');
  await page.getByRole('button',{name:'← Back'}).click();
  await page.evaluate(() => window.__TEST_RELEASE_PURUSHA_CORE__()); await page.waitForTimeout(300);
  assert.equal(await page.locator('html').getAttribute('data-content-book'),'bhagavad-gita','leaving history cancels its pending open');

  await page.keyboard.press('a'); await page.locator('#diksoochi').waitFor();
  await setSaved(purusha,'home'); await page.reload({waitUntil:'domcontentloaded'}); await page.locator('#diksoochi').waitFor();
  await page.evaluate(() => { delete window.__TEST_RELEASE_PURUSHA_CORE__; window.__TEST_PURUSHA_GATES__ = []; sessionStorage.setItem('__TEST_HOLD_PURUSHA_CORE__','1'); });
  await page.locator('#continue-journey-link').click();
  await page.waitForFunction(() => typeof window.__TEST_RELEASE_PURUSHA_CORE__ === 'function');
  await page.locator('#diksoochi [data-profile-pill]').first().click();
  await page.locator('#switch-manage-profiles-button').click(); await page.locator('#profile-selection').waitFor({state:'visible'});
  const otherPid = await page.locator('#profile-list .profile-select').evaluateAll((items, current) => items.find((item) => item.dataset.pid !== String(current))?.dataset.pid, seed.pid);
  assert.ok(otherPid, 'a second profile is available for the race test');
  await page.locator(`#profile-list .profile-select[data-pid="${otherPid}"]`).click();
  await page.waitForFunction((id) => document.querySelector('[data-profile-pill]')?.dataset.pid === String(id), otherPid);
  await page.evaluate(() => window.__TEST_RELEASE_PURUSHA_CORE__()); await page.waitForTimeout(300);
  assert.equal(await page.locator('[data-profile-pill]').first().getAttribute('data-pid'), otherPid, 'a later profile choice wins');
  assert.notEqual(await page.locator('html').getAttribute('data-content-book'), 'purusha-sukta', 'old profile request does not open its book');

  console.log('PASS: Stage B mixed-book history, Continue choice and offline reopening');
};
