const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const app = path.resolve(__dirname, '../../..');
const source = path.resolve(process.env.MYGITA_MEDIA_ROOT || path.join(app, '../media'));
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mygita-hidden-'));
  const media = path.join(tmp, 'media');
  let browser, context;
  try {
    fs.cpSync(source, media, {recursive:true, filter:(entry)=>!entry.split(path.sep).includes('.git')});
    const catalogPath=path.join(media,'catalog.json');
    const catalog=JSON.parse(fs.readFileSync(catalogPath,'utf8'));
    const v2=catalog.product_config.schema_version===2;
    const ref=v2?catalog.product_config.product_book_experiences:catalog.product_config.book_experiences;
    const file=path.join(media,ref.path);let text=fs.readFileSync(file,'utf8');const original=text;
    const disabled=v2?'gita-yoga':'gita-chant';
    text=v2?text.replace('bhagavad-gita#bhagavad-gita#gita-yoga#true','bhagavad-gita#bhagavad-gita#gita-yoga#false'):text.replace('bhagavad-gita#gita-chant#player-4#true#','bhagavad-gita#gita-chant#player-4#false#');
    assert.notEqual(text,original);fs.writeFileSync(file,text);ref.hash=crypto.createHash('sha256').update(text).digest('hex');fs.writeFileSync(catalogPath,JSON.stringify(catalog));
    browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
    context=await browser.newContext();context.setDefaultTimeout(30000);
    await context.addInitScript(()=>{window.__MYGITA_PROFILE_API__={async getSession(){return {ok:true,profileIds:[]}},async getProfile(profileId){return {ok:true,profile:{profileId,fields:{name:'Reader',preferred_language:'English'}}}},async verifyProfile(id){return this.getProfile(id)},async forgetSession(){return {ok:true}},async renderVerificationTurnstile(){return {token:async()=>'test',reset(){}}}}});
    const page=await context.newPage();const errors=[];page.on('pageerror',(error)=>errors.push(error.message));
    await page.goto(pathToFileURL(path.join(app,'index.html')).href,{waitUntil:'domcontentloaded'});
    await page.locator('#profile-attach-id').fill('GJ-0000-0001');await page.getByRole('button',{name:'Continue'}).click();
    await page.locator('#home-collections-input').setInputFiles(media);
    await page.waitForFunction(()=>window.__MYGITA_STAGE_A_DIAGNOSTICS__?.status==='fresh');
    await page.waitForFunction(()=>document.querySelector('#book-list')?.textContent.trim().length>0);
    assert.equal(await page.locator(`#${disabled}-link`).count(),0,'the disabled experience is hidden in file mode');
    assert.ok(await page.locator('[data-experience-card]').count()>0);
    assert.deepEqual(errors,[]);
    console.log('Stage B file-mode Media visibility passed');
  } finally {await context?.close();await browser?.close();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch((error)=>{console.error(error);process.exitCode=1});
