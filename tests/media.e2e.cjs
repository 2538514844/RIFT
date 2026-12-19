const test=require('node:test');
const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {file}=require('./fixtures.cjs');
const {editor}=require('./browser.cjs');

test('真实素材 · 离线导入、探测、试听、移除、打包重开、错误与取消',async t=>{
 const {page,el,click,evaluate,key,ready,load,add,save}=await editor(t);
 const inventory=()=>evaluate(()=>pool.slice(8).map(a=>[a.name,a.kind,a.frames||0,a.audio?.rate||0,a.audio?.pcm.length||0,a.width||0]));
 await add('clock.mp4','clock.mov','clock.webm','tune.wav','song.mp3','still.png');
 const before=await inventory();
 for(const video of before.slice(0,3))assert.deepEqual(video,['clock','video',360,48000,2,384]);
 assert.deepEqual(before[3],['tune','audio',360,44100,2,0]);
 assert.equal(before[4][1],'audio');
 assert.equal(before[5][1],'image');
 await click('[data-asset="11"] .asset-info');
 await evaluate(()=>$('sourcePreview').play());
 await page.waitForFunction(()=>$('sourcePreview').currentTime>.08);
 await click('#removeAsset');
 assert.equal((await inventory()).length,5);
 await key('Control+z');assert.deepEqual(await inventory(),before);
 await key('Control+z');assert.deepEqual(await inventory(),[]);
 await key('Control+Shift+z');assert.deepEqual(await inventory(),before);
 const path=await save();
 const bytes=await readFile(path);
 assert.equal(bytes.subarray(0,7).toString(),'RIFT05\n');
 assert.equal(bytes.includes(await readFile(file('clock.mp4'))),true);
 await page.reload();await load(path);
 assert.deepEqual(await inventory(),before);
 assert.equal(await evaluate(()=>$('saveState').textContent),'已载入工程');
 await load({name:'broken.rift',mimeType:'application/octet-stream',buffer:bytes.subarray(0,12000)});
 assert.deepEqual(await inventory(),before);
 assert.match(await el('#toast').innerText(),/不完整/);
 await el('#files').setInputFiles(['25.mp4','vfr.mp4'].map(file));
 await ready();
 assert.equal((await el('#dialog').innerText()).match(/30 fps 恒定帧率/g).length,2);
 await click('#mediaDone');
 await el('#files').setInputFiles({name:'error.mp4',mimeType:'video/mp4',buffer:Buffer.from('bad')});
 await ready();assert.match(await el('#dialog').innerText(),/损坏|不支持/);await click('#mediaDone');
 await evaluate(async()=>{
  const promise=importMedia([pool[8].file]);
  $('cancelMedia').click();await promise
 });
 assert.deepEqual(await inventory(),before);
 await click('[data-asset="8"] .asset-info');await click('#close');
 assert.ok(await evaluate(()=>!previewUrl));
 await page.reload();await add('still.png');
 const json=JSON.parse(await readFile(await save(),'utf8'));
 assert.match(json.assets[0].src,/^data:image\/png/);
 assert.equal(json.doc.schema,'rift-ui/0.1')
});
