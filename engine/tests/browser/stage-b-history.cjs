const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../../js');
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/') return res.end('<!doctype html><title>Stage B storage</title>');
  const file = path.resolve(root, pathname.slice(1));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader('Content-Type', 'application/javascript'); fs.createReadStream(file).pipe(res);
});
(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {}) });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const result = await page.evaluate(async () => {
      const { ProfileStore } = await import('/profile-store.js');
      const store = new ProfileStore({databaseName:'stage-b-rollback'}); await store.open();
      const profile = await store.attach({pid:'GJ-TEST-0001',name:'Reader'});
      const other = await store.attach({pid:'GJ-TEST-0002',name:'Other'});
      await store.saveResume({pid:profile.pid,view:'experience',product:'bhagavad-gita',experience:'gita-700',sid:'2.47',savedAt:'2026-01-01T00:00:00.000Z'});
      await store.recordDiksoochiEngagement({pid:profile.pid,experience:'gita-700',sid:'2.47',chapter:'2',seconds:10,occurredAt:'2026-01-01T00:00:00.000Z'});
      const before = await store.getDiksoochiDetails(profile.pid);
      const location = {pid:profile.pid,profileCreatedAt:profile.createdAt,product:'sukta',book:'purusha-sukta',experience:'sukta-chant',sid:'1.1',language:'en',savedAt:'2026-01-02T00:00:00.000Z'};
      await store.saveStageBResume({...location,view:'experience'});
      await store.recordStageBEngagement({...location,chapter:'1',seconds:10,occurredAt:location.savedAt});
      await store.recordStageBEngagement({...location,pid:other.pid,profileCreatedAt:other.createdAt,chapter:'1',seconds:10,occurredAt:location.savedAt});
      const both = await store.getStageBHistory(profile.pid);
      const oldUnchanged = await store.getDiksoochiDetails(profile.pid);
      const summary = await store.getStageBSummary(profile.pid, 'bhagavad-gita');
      await store.saveResume({pid:profile.pid,view:'home',savedAt:'2026-01-03T00:00:00.000Z'});
      const afterA = await store.getResume(profile.pid);
      await store.recordDiksoochiEngagement({pid:profile.pid,experience:'gita-700',sid:'2.47',chapter:'2',seconds:10,occurredAt:'2026-01-03T00:00:00.000Z'});
      const afterRollback = await store.getStageBHistory(profile.pid);
      // Simulate A removing the profile using the actual A delete semantics.
      await new Promise((resolve, reject) => { const tx = store.database.transaction(['profiles','resumePoints','diksoochiEngagement'], 'readwrite'); tx.objectStore('profiles').delete(profile.pid); tx.objectStore('resumePoints').delete(profile.pid); const rows = tx.objectStore('diksoochiEngagement'); const cursor = rows.index('pid').openKeyCursor(IDBKeyRange.only(profile.pid)); cursor.onsuccess = () => { if (cursor.result) { rows.delete(cursor.result.primaryKey); cursor.result.continue(); } }; tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
      await new Promise((resolve) => setTimeout(resolve, 5));
      const replacement = await store.attach({pid:profile.pid,name:'Reader again'});
      const hidden = await store.getStageBHistory(profile.pid);
      const cleaned = await store.cleanupStageBHistory();
      const secondCleanup = await store.cleanupStageBHistory();
      const otherRows = await store.getStageBHistory(other.pid);
      let staleRejected = false;
      try { await store.recordStageBEngagement({...location,chapter:'1',seconds:10,occurredAt:location.savedAt}); } catch (_) { staleRejected = true; }
      return {before,both,oldUnchanged,afterA,hidden,cleaned,otherRows,staleRejected,replacement,summary,secondCleanup,afterRollback};
    });
    assert.deepEqual(result.before, result.oldUnchanged, 'B must not modify or merge A history');
    assert.equal(result.afterRollback.length, 2);
    assert.equal(result.afterRollback.find((row) => row.legacy).count, 2, 'A activity stays in its original row');
    assert.equal(result.afterRollback.find((row) => !row.legacy).count, 1, 'B activity stays in its separate row');
    assert.equal(result.both.length, 2); assert.deepEqual(result.summary, {hasRows:true,chapters:0,shlokas:0}); assert.ok(result.afterA.s25b.last); assert.equal(result.afterA.s25b.selected.sukta.book, 'purusha-sukta'); assert.equal(result.afterA.s25b.selected.sukta.experiences['purusha-sukta'], 'sukta-chant');
    assert.equal(result.hidden.length, 0); assert.ok(result.cleaned >= 1);
    assert.equal(result.otherRows.length, 1); assert.equal(result.staleRejected, true); assert.equal(result.secondCleanup, 0);
    await page.context().setOffline(true);
    const offlineRows = await page.evaluate(async () => { const { ProfileStore } = await import('/profile-store.js'); return new ProfileStore({databaseName:'stage-b-rollback'}).getStageBHistory('GJ-TEST-0002'); });
    assert.equal(offlineRows.length, 1, 'cached history remains readable offline');
    await page.context().setOffline(false);
    console.log('Stage B storage rollback and profile reattachment passed');
  } finally { await browser?.close(); await new Promise((resolve) => server.close(resolve)); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
