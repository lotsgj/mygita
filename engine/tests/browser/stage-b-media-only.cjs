const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { chromium } = require('playwright');
const app = path.resolve(__dirname, '../../../dist/mygita');
const media = path.resolve(process.env.MYGITA_MEDIA_ROOT || path.resolve(__dirname, '../../../../media'));
const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');
const mime = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.csv':'text/csv','.svg':'image/svg+xml','.ttf':'font/ttf'};
const server = http.createServer((req,res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/^\/+/, '') || 'index.html';
  const file = path.resolve(app, rel);
  if (!file.startsWith(app + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
  res.setHeader('content-type', mime[path.extname(file)] || 'application/octet-stream'); fs.createReadStream(file).pipe(res);
});
(async () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(media,'catalog.json'),'utf8'));
  const files = new Map();
  const append = (ref, row) => { const text = fs.readFileSync(path.join(media,ref.path),'utf8').trimEnd() + '\n' + row + '\n'; files.set(ref.path,text); ref.hash=hash(text); };
  const v2 = catalog.product_config.schema_version === 2;
  append(catalog.product_config.products, 'new-product#true#99#sa#en#en,kn#new-book#new-reader#new-book#new-reader');
  append(catalog.product_config.product_books, 'new-product#new-book#true#1');
  append(catalog.product_config.book_experiences, v2 ? 'new-book#new-reader#player-4#1#' : 'new-book#new-reader#player-4#true#1');
  if (v2) append(catalog.product_config.product_book_experiences, 'new-product#new-book#new-reader#true');
  append(catalog.product_config.product_names.en, 'new-product#New product#New#');
  append(catalog.product_config.book_names.en, 'new-book#New book#New book#');
  append(catalog.product_config.experience_names.en, 'new-book#new-reader#New reader#New experience#Read#Read verses#Verses');
  const manifest = JSON.parse(fs.readFileSync(path.join(media,'book/bhagavad-gita/manifest.json'),'utf8'));
  const old = manifest.experiences.find((entry) => entry.id === 'gita-chant');
  const config = JSON.parse(fs.readFileSync(path.join(media,old.configuration),'utf8'));
  config.id='new-reader'; config.verseCollection='new-book';
  const configPath='book/new-book/experience/new-reader/configuration.json'; const configText=JSON.stringify(config);
  files.set(configPath,configText); manifest.files.push({path:configPath,hash:hash(configText)});
  for (const registry of [manifest.runtime_view.registries.verses.structural, ...Object.values(manifest.runtime_view.registries.verses.localized)]) {
    const text=fs.readFileSync(path.join(media,registry),'utf8').replaceAll('bhagavad-gita#','new-book#');
    files.set(registry,text); manifest.files.find((entry)=>entry.path===registry).hash=hash(text);
  }
  manifest.book_id='new-book'; manifest.name={en:'New book'};
  manifest.experiences=[{...old,id:'new-reader',configuration:configPath,files:old.files.map((file)=>file===old.configuration?configPath:file)}];
  const manifestPath='book/new-book/manifest.json', manifestText=JSON.stringify(manifest);
  files.set(manifestPath,manifestText); catalog.books.push({book_id:'new-book',manifest:manifestPath,manifest_hash:hash(manifestText)});
  await new Promise((resolve)=>server.listen(0,'127.0.0.1',resolve));
  let browser,context;
  try {
    browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
    context=await browser.newContext({serviceWorkers:'block'}); context.setDefaultTimeout(25000);
    await context.addInitScript(()=>{window.__MYGITA_PROFILE_API__={async getSession(){return {ok:true,profileIds:[]}},async getProfile(profileId){return {ok:true,profile:{profileId,fields:{name:'Reader',preferred_language:'English'}}}},async verifyProfile(id){return this.getProfile(id)},async forgetSession(){return {ok:true}},async renderVerificationTurnstile(){return {token:async()=>'test',reset(){}}}}});
    await context.route('https://media.gitajyoti.org/**',(route)=>{
      const rel=decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/+/, '');
      if(rel==='catalog.json')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(catalog)});
      if(files.has(rel))return route.fulfill({status:200,contentType:mime[path.extname(rel)]||'text/plain',body:files.get(rel)});
      const file=path.resolve(media,rel);if(!file.startsWith(media+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404});
      return route.fulfill({status:200,contentType:mime[path.extname(file)]||'application/octet-stream',body:fs.readFileSync(file)});
    });
    const page=await context.newPage();const errors=[];page.on('pageerror',(error)=>errors.push(error.message));
    const base=`http://127.0.0.1:${server.address().port}/`;
    await page.goto(`${base}?product=new-product&book=new-book&play=new-reader`,{waitUntil:'domcontentloaded'});
    await page.locator('#profile-attach-id').fill('GJ-0000-0001');await page.getByRole('button',{name:'Continue'}).click();
    await page.locator('#sid-label').waitFor();
    assert.equal(await page.locator('html').getAttribute('data-content-book'),'new-book');
    assert.ok(await page.locator('#renderer-root').innerText());
    assert.deepEqual(errors,[]);
    console.log('Stage B Media-only product, book and experience passed');
  } finally {await context?.close();await browser?.close();await new Promise((resolve)=>server.close(resolve));}
})().catch((error)=>{console.error(error);process.exitCode=1});
