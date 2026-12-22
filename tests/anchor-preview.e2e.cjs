const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {resolve,join} = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

const folder = process.env.RIFT_ANCHOR_PACKAGE;
test('锚点 V1 · 离线逐帧、切换图层与引擎、同帧播放', {skip: !folder, timeout: 90000}, async t => {
  const browser = await chromium.launch(process.env.RIFT_BROWSER ?
    {executablePath: process.env.RIFT_BROWSER} : {channel:'chrome'});
  const errors = [];
  t.after(async()=>{await browser.close();assert.deepEqual(errors,[])});
  const page = await browser.newPage({offline:true,viewport:{width:1440,height:936}});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  page.setDefaultTimeout(10000);
  await page.goto(pathToFileURL(resolve(folder,'index.html')).href);
  await page.waitForFunction(()=>!document.querySelector('#play').disabled);
  const read = selector=>page.locator(selector).innerText();
  const pressed = selector=>page.locator(selector).getAttribute('aria-pressed');
  const seek = async i=>{
    await page.locator('#scrub').evaluate((el,i)=>{
      el.value=i;el.dispatchEvent(new Event('input'));
    },i);
    await page.waitForFunction(i=>!document.querySelector('video').seeking &&
      document.querySelector('#time').textContent.startsWith((i+1)+' / '),i);
  };
  const snapshot = async name=>{
    if(!process.env.RIFT_ANCHOR_SHOTS)return;
    await page.screenshot({path:join(process.env.RIFT_ANCHOR_SHOTS,name+'.png')});
  };
  const docs=['cotracker3','lk'].map(name=>JSON.parse(fs.readFileSync(join(folder,name+'.json'),'utf8')));
  const {start,end}=docs[0].source;
  const reference=docs[0].reference;
  const idx=docs[0].frames.findIndex(f=>f.occluded);
  assert.ok(idx>=0);
  assert.equal(await read('#frame'),'源帧 '+start);
  // Compare the browser's projected plane against every JSON corner, including
  // oblique edge cases where a rounded CSS denominator has the greatest effect.
  const worst=await page.evaluate(()=>{
    let worst=0;
    for(const track of Object.values(data.tracks)){
      for(const sample of track){
        const el=$('sign');
        transform(el,sample.matrix);
        const m=el.computedStyleMap().get('transform').toMatrix();
        for(const [j,[u,v]] of [[0,0],[1,0],[1,1],[0,1]].entries()){
          const p=new DOMPoint(u*el.naturalWidth,v*el.naturalHeight).matrixTransform(m);
          const [x,y]=sample.corners[j];
          worst=Math.max(worst, Math.hypot(p.x/p.w-x,p.y/p.w-y));
        }
      }
    }
    overlay();
    return worst;
  });
  assert.ok(worst<.05,'网页四角最大误差 '+worst);
  t.diagnostic('浏览器四角最大投影误差 '+worst.toFixed(6)+' px');
  await seek(reference-start);
  await snapshot('wall');
  const target=Number(process.env.RIFT_ANCHOR_OCCLUDED || idx);
  await seek(target);
  await snapshot('front');
  await page.click('#matte');
  assert.equal(await pressed('#matte'),'false');
  await snapshot('through');
  await page.click('#matte');
  const pts=async selector=>page.locator(selector).evaluate(el=>{
    // CSS text serialization rounds the tiny projective terms. Read the computed matrix.
    const matrix=el.computedStyleMap().get('transform').toMatrix();
    return [[0,0],[1,0],[1,1],[0,1]].map(([u,v])=>{
      const p=new DOMPoint(u*el.naturalWidth,v*el.naturalHeight).matrixTransform(matrix);
      return [p.x/p.w,p.y/p.w];
    });
  });
  const check=async (selector,doc,i)=>{
    const corners=(doc.manual.find(k=>k.frame===start+i)||doc.frames[i]).corners;
    const got=await pts(selector);
    for(let j=0;j<4;j++)for(let k=0;k<2;k++){
      assert.ok(Math.abs(got[j][k]-corners[j][k])<.05,JSON.stringify({got,corners}));
    }
  };
  await check('#sign',docs[0],target);
  await page.click('[data-engine="lk"]');
  assert.equal(await read('#frame'),'源帧 '+(start+target));
  await check('#sign',docs[1],target);
  await page.click('[data-mode="grid"]');
  await check('#grid',docs[1],target);
  await snapshot('grid');
  await page.click('[data-mode="raw"]');
  assert.equal(await page.locator('#grid').isVisible(),false);
  assert.equal(await page.locator('#sign').isVisible(),false);
  await snapshot('raw');
  await page.click('[data-mode="sign"]');
  await seek(end-start-1);
  await page.click('#next');
  assert.equal(await read('#frame'),'源帧 '+(end-1));
  await check('#sign',docs[1],end-start-1);
  await page.click('[data-engine="cotracker3"]');
  await check('#sign',docs[0],end-start-1);
  await snapshot('turn');
  await seek(0);
  await page.click('#prev');
  await page.click('#next');
  await page.waitForFunction(()=>document.querySelector('#scrub').value==='1'&&!document.querySelector('video').seeking);
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(()=>document.querySelector('#scrub').value==='2'&&!document.querySelector('video').seeking);
  await page.click('#rate');
  assert.equal(await read('#rate'),'1×');
  await page.click('#play');
  await page.waitForFunction(()=>+document.querySelector('#scrub').value>=6);
  await page.click('[data-engine="lk"]');
  assert.equal(await page.locator('video').evaluate(v=>v.paused),false);
  await page.waitForFunction(()=>+document.querySelector('#scrub').value>=15);
  await page.click('#play');
  assert.equal(await page.locator('video').evaluate(v=>v.paused),true);
  await seek(end-start-4);
  await page.click('#view');
  await page.waitForFunction(()=>+document.querySelector('#scrub').value<12);
  await page.click('#view');
  assert.equal(await page.locator('video').evaluate(v=>v.paused),true);
  await page.setViewportSize({width:390,height:760});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await snapshot('compact');
});
