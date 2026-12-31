const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { chromium } = require('playwright');
const app = path.resolve(__dirname, '../../../dist/mygita');
const media = path.resolve(process.env.MYGITA_MEDIA_ROOT || path.resolve(__dirname, '../../../../media'));
const mime = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.csv':'text/csv','.svg':'image/svg+xml','.ttf':'font/ttf'};
const server = http.createServer((req,res) => { const rel=decodeURIComponent(new URL(req.url,'http://localhost').pathname).replace(/^\/+/, '') || 'index.html'; const file=path.resolve(app,rel); if (!file.startsWith(app+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()) return res.writeHead(404).end(); res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream'); fs.createReadStream(file).pipe(res); });
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const read = rel => fs.readFileSync(path.join(media,rel),'utf8');
(async () => {
 const original=JSON.parse(read('catalog.json')); const settings=structuredClone(original); const v2=original.product_config.schema_version===2;
 const ref=v2?settings.product_config.product_book_experiences:settings.product_config.book_experiences;
 let table=read(ref.path); const oldTable=table;
 table=v2?table.replace('bhagavad-gita#bhagavad-gita#gita-yoga#true','bhagavad-gita#bhagavad-gita#gita-yoga#false'):table.replace('bhagavad-gita#gita-yoga#player-2#true#','bhagavad-gita#gita-yoga#player-2#false#');
 assert.notEqual(table,oldTable); ref.hash=hash(table);
 const changed=new Map([[ref.path,table]]);
 if (!v2) { const products=settings.product_config.products; const old=read(products.path); const next=old.replace('#bhagavad-gita#gita-yoga#bhagavad-gita#gita-700','#bhagavad-gita#gita-chant#bhagavad-gita#gita-700'); assert.notEqual(old,next); products.hash=hash(next); changed.set(products.path,next); }
 const verseCatalog=structuredClone(original); const book=verseCatalog.books.find(x=>x.book_id==='bhagavad-gita'); const manifest=JSON.parse(read(book.manifest));
 const file=manifest.files.find(x=>x.path.endsWith('/verses/master_sa.csv')); const lines=read(file.path).split('\n'); const i=lines.findIndex(x=>x.startsWith('2#47#2.47#')); assert.ok(i>=0); const fields=lines[i].split('#'); fields[4]+=' TESTVERSE'; lines[i]=fields.join('#'); const verse=lines.join('\n'); file.hash=hash(verse); const manifestText=JSON.stringify(manifest); book.manifest_hash=hash(manifestText);
 const verseChanged=new Map([[book.manifest,manifestText],[file.path,verse]]);
 await new Promise(r=>server.listen(0,'127.0.0.1',r)); let browser;
 try { browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 const base=`http://127.0.0.1:${server.address().port}/`;
 for (const scenario of ['settings','hidden-resume','verse']) {
  let published=false; const context=await browser.newContext({serviceWorkers:'block'});context.setDefaultTimeout(20000);
  await context.addInitScript(()=>{window.__MYGITA_PROFILE_API__={async getSession(){return {ok:true,profileIds:[]}},async getProfile(profileId){return {ok:true,profile:{profileId,fields:{name:'Reader',preferred_language:'English'}}}},async verifyProfile(id){return this.getProfile(id)},async forgetSession(){return {ok:true}},async renderVerificationTurnstile(){return {token:async()=>'test',reset(){}}}}});
  await context.route('https://media.gitajyoti.org/**',async route=>{const u=new URL(route.request().url());const rel=decodeURIComponent(u.pathname).replace(/^\/+/, ''); if(rel==='catalog.json')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(!published?original:scenario==='verse'?verseCatalog:settings)});const map=scenario==='verse'?verseChanged:changed;const next=map.get(rel); const requested=u.searchParams.get('v'); if(next && requested===hash(next))return route.fulfill({status:200,contentType:mime[path.extname(rel)]||'application/octet-stream',body:next});const file=path.resolve(media,rel);if(!file.startsWith(media+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404});return route.fulfill({status:200,contentType:mime[path.extname(file)]||'application/octet-stream',body:fs.readFileSync(file)});});
  const page=await context.newPage(); await page.goto(base,{waitUntil:'domcontentloaded'});await page.locator('#profile-attach-id').fill('GJ-0000-0001');await page.getByRole('button',{name:'Continue'}).click();await page.locator('#gita-yoga-link').waitFor();
  const open=async (experience,sid='2.47')=>{await page.goto(`${base}?product=bhagavad-gita&book=bhagavad-gita&play=${experience}&sid=${sid}`,{waitUntil:'domcontentloaded'});await page.locator('#app').waitFor(); await page.waitForFunction(()=>document.querySelector('#sid-label')?.textContent.includes('2.47'));};
  if(scenario==='hidden-resume') await open('gita-yoga');
  if(scenario==='verse') await open('gita-chant');
  published=true;
  if(scenario==='settings') { await page.goto(`${base}?view=diksoochi`,{waitUntil:'domcontentloaded'}); await page.waitForFunction(()=>!document.querySelector('#gita-yoga-link')); published=false; await page.evaluate(()=>window.dispatchEvent(new Event('online'))); await page.locator('#gita-yoga-link').waitFor(); await open('gita-sara'); published=true; await page.evaluate(()=>window.dispatchEvent(new Event('online'))); await page.waitForFunction(expected=>Object.keys(localStorage).filter(k=>k.includes('stage-a-config:')).some(k=>JSON.parse(localStorage[k]).catalog.product_config[expected.key].hash===expected.hash),{key:v2?'product_book_experiences':'book_experiences',hash:ref.hash}); await page.keyboard.press('ArrowRight'); await page.keyboard.press('a'); await page.locator('#diksoochi').waitFor(); await page.waitForFunction(()=>!document.querySelector('#gita-yoga-link')); for(let n=0;n<2;n++){await page.goto(`${base}?view=diksoochi`,{waitUntil:'domcontentloaded'});await page.locator('#diksoochi').waitFor();assert.equal(await page.locator('#gita-yoga-link').count(),0);} }
  if(scenario==='hidden-resume') {
    await page.evaluate(() => new Promise((resolve,reject) => { const request=indexedDB.open('gitaverse-profiles'); request.onerror=()=>reject(request.error); request.onsuccess=()=>{const db=request.result;const tx=db.transaction('resumePoints','readwrite');const store=tx.objectStore('resumePoints');const get=store.get('GJ-0000-0001');get.onsuccess=()=>{const row=get.result||{pid:'GJ-0000-0001'}; const savedAt='2199-01-01T00:00:00.000Z';row.s25b={...row.s25b,last:{product:'bhagavad-gita',book:'bhagavad-gita',experience:'gita-yoga',sid:'2.47',language:'en',savedAt},lastView:{value:'experience',savedAt}};store.put(row)};tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>reject(tx.error)}}));
    await page.goto(base,{waitUntil:'domcontentloaded'}); await page.locator('#app').waitFor();
    await page.waitForFunction(expected=>Object.keys(localStorage).filter(k=>k.includes('stage-a-config:')).some(k=>JSON.parse(localStorage[k]).catalog.product_config[expected.key].hash===expected.hash),{key:v2?'product_book_experiences':'book_experiences',hash:ref.hash});
    const beforeSid=await page.locator('#sid-label').innerText(); await page.keyboard.press('ArrowRight'); await page.waitForFunction(previous=>document.querySelector('#sid-label')?.textContent.trim()!==previous.trim(),beforeSid);
    for(let n=0;n<2;n++){await page.goto(base,{waitUntil:'domcontentloaded'});await page.locator('#diksoochi').waitFor();assert.equal(await page.locator('#gita-yoga-link').count(),0,'hidden saved experience must not reopen');}
  }
  if(scenario==='verse') { await page.goto(`${base}?product=bhagavad-gita&book=bhagavad-gita&play=gita-chant&sid=2.47`,{waitUntil:'domcontentloaded'}); await page.waitForFunction(expected=>Object.keys(localStorage).filter(k=>k.includes('stage-a-config:')).some(k=>JSON.parse(localStorage[k]).catalog.books.find(b=>b.book_id==='bhagavad-gita').manifest_hash===expected),book.manifest_hash);for(let n=0;n<2;n++){await open('gita-chant');await page.getByText('TESTVERSE',{exact:false}).first().waitFor();} }
  console.log(`Media refresh ${scenario} passed`);await context.close();
 }
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1});
