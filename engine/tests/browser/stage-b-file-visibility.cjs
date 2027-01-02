const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const gitaVisibility = require('./gita-visibility.cjs');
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
    const read = (file) => fs.readFileSync(path.join(media, file), 'utf8');
    const disabled = JSON.parse(read('catalog.json')).product_config.schema_version === 2 ? 'gita-yoga' : 'gita-chant';
    const { catalog, ref, table } = gitaVisibility(read, { [disabled]: false });
    fs.writeFileSync(path.join(media, ref.path), table);
    fs.writeFileSync(path.join(media, 'catalog.json'), JSON.stringify(catalog));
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
