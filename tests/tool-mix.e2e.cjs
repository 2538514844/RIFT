const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');

test('纵移、旋转与不透明度组合在标记处写点，移动播放头不改变待应用锚点',async t=>{
 const {page,el,evaluate,click,key}=await editor(t);
 const original=await evaluate(()=>doc);
 await click('[data-panel="tools"]');await click('#composeTool');
 await el('#groupName').fill('命中弹跳');await click('#addGroupStep');
 const steps=page.locator('.group-row select');
 for(const [i,label] of ['定点纵移','定点旋转','定点不透明度'].entries())await steps.nth(i).selectOption({label});
 await click('#saveGroup');
 await click('#mark');
 assert.equal(await el('#toolAnchor option[value="45"]').innerText(),'标记 · 270 帧');
 await click('#mark');
 assert.equal(await el('#toolAnchor option[value="45"]').count(),0);
 await el('#toolAnchor').selectOption({label:'标记 · 285 帧'});
 assert.deepEqual(await evaluate(()=>[f,previewClip.keys.y,previewClip.keys.rot[1],previewClip.keys.opacity[1]]),
  [285,[[54,0],[60,-72],[66,0]],[60,8],[60,30]]);
 assert.deepEqual(await evaluate(()=>doc),original);
 await key('Escape');assert.equal(await evaluate(()=>previewClip),null);
 await click('#previewTool');await evaluate(()=>go(300));
 await el('#value-s1-amount').fill('50');
 assert.deepEqual(await evaluate(()=>previewClip.keys.y[1]),[60,-36]);
 assert.ok(await evaluate(()=>['y','rot','opacity'].every(k=>$('lane-'+k).getBoundingClientRect().height>25)));
 await click('#applyTool');
 const now=await evaluate(()=>doc.clips[3].keys);
 assert.deepEqual(now.opacity[1],[60,30]);assert.deepEqual(now.rot[1],[60,8]);assert.deepEqual(now.y[1],[60,-36]);
 assert.deepEqual(now.x,original.clips[3].keys.x);
 await click('#undo');assert.deepEqual(await evaluate(()=>doc),original)
});

test('跨层组合文件换工程重绑、开放参数、取消、整组撤销、脱离工具重开和无损导出',async t=>{
 const ui=await editor(t,1440,900);
 const {page,el,evaluate,click,add,key,jump,load,save}=ui;
 const {compare,shot}=require('./offline-check.cjs');
 const {readFile}=require('node:fs/promises');
 const {write}=require('./subject-card.cjs');
 write('block');await add('block.png');
 await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await evaluate(()=>{
  const c=doc.clips[0];
  const result=EditModel.duplicate(doc,{lane:'v',id:c.id},LaneUI.layout());
  doc=result.doc;
  const p=doc.parts.at(-1),e=SceneFX.create('outer');
  e.keys.radius=[[0,8],[12,44],[23,14]];
  Object.assign(p,{start:10,d:24,mask:{...MaskModel.create('polygon'),points:[[.35,.2],[.62,.2],[.65,.9],[.35,.9]]},mix:{effects:[e]}});
  doc=EditModel.adjustment(doc,LaneUI.layout(),8,28).doc;
  doc.parts.at(-1).mix.effects=[SceneFX.create('shake')];
  render()
 });
 await jump(10);
 await click('[data-panel="tools"]');await click('#composeTool');await click('#captureGroup');
 await el('#sceneName').fill('定格光效');
 const expose=async (name,label)=>{
  const field=await el('#exposeChoice').evaluate((e,name)=>[...e.options].find(o=>o.textContent.includes(name))?.value,name);
  assert.ok(field,'应有可开放的参数 '+name);
  await el('#exposeChoice').selectOption(field);await click('#exposeAdd');await el('#expose-'+field).fill(label)
 };
 await expose('12f 半径','光圈峰值');await expose('羽化','边缘柔和');await expose('光色','发光色');
 await shot(ui,'#dialog','s7-capture');
 await click('#captureSave');
 assert.equal(await el('[for=param-p1]').innerText(),'光圈峰值');
 const id=await el('#toolSelect').inputValue();
 await click('#manageTools');
 const [download]=await Promise.all([page.waitForEvent('download'),click('[data-save="'+id+'"]')]);
 const path=await download.path(),data=JSON.parse(await readFile(path));
 assert.deepEqual(data.layers.map(q=>q.start),[0,-2]);
 assert.doesNotMatch(JSON.stringify(data),/"(asset|sourceIn|maskId|clipId|bind|uid|markId)"|block.png/);
 await evaluate(()=>localStorage.removeItem('rift.toolbox.v1'));await page.reload();
 await add('clock.mp4','mask.png');await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await evaluate(()=>{doc=Layers.register(doc,9).doc;render()});
 await jump(35);
 const before=await evaluate(()=>doc);
 await click('[data-panel="tools"]');await el('#toolFile').setInputFiles(path);
 await page.waitForFunction(id=>$('toolSelect').value===id,id);
 await click('#previewTool');
 assert.equal(await evaluate(()=>previewProject?.parts.at(-2).start),35,await el('#moveStatus').innerText());
 await key('Escape');assert.equal(await evaluate(()=>previewProject),null);
 assert.deepEqual(await evaluate(()=>doc),before);
 await el('#sceneMedia-0').selectOption('8');await el('#sceneFrame-0').fill('50');await key('Tab');
 await el('#sceneMask-0').selectOption('image-1');
 await el('#value-p1').fill('72.5');await el('#value-p2').fill('7');
 await el('#param-p3').evaluate(e=>{e.value='#ef5030';e.dispatchEvent(new Event('input'))});
 const subject=await evaluate(()=>previewProject?.parts.at(-2));
 assert.equal(subject?.sourceIn,50,await el('#moveStatus').innerText());assert.equal(subject.mask.maskId,1);
 assert.equal(subject.mask.feather,7);assert.equal(subject.mix.effects[0].keys.radius[1][1],72.5);
 assert.equal(subject.mix.effects[0].params.color,'#ef5030');
 await shot(ui,'#inspector','s7-panel');
 await click('#managePresets');await el('#presetName').fill('高光');await click('#savePreset');
 await click('#resetTool');await el('#presetList').selectOption({label:'高光'});
 assert.equal(await el('#value-p1').inputValue(),'72.5');
 await click('#applyTool');const after=await evaluate(()=>doc);
 assert.deepEqual(after.parts.at(-2),subject);
 await click('#undo');assert.deepEqual(await evaluate(()=>doc),before);
 await click('#redo');assert.deepEqual(await evaluate(()=>doc),after);
 const project=await save();
 await evaluate(()=>localStorage.removeItem('rift.toolbox.v1'));await page.reload();await load(project);
 assert.deepEqual(await evaluate(()=>doc),after);await compare(ui,47)
});
test('工具箱组合背景与运镜，缺少标记不提交，在指定标记同时生效',async t=>{
 const {page,el,evaluate,click,key}=await editor(t);
 const {file}=require('./fixtures.cjs');
 await click('[data-panel="tools"]');await el('#firstMask').setInputFiles(file('mask.png'));
 await page.waitForFunction(()=>!mediaJob&&$('toolSelect').value==='background-flash');
 await click('#composeTool');await el('#groupName').fill('背景与旋转');
 await page.locator('.group-row select').nth(1).selectOption({label:'定点旋转'});
 await click('#saveGroup');
 const original=await evaluate(()=>doc);
 await click('#previewTool');assert.match(await el('#moveStatus').innerText(),/标记/);
 assert.deepEqual(await evaluate(()=>doc),original);
 await el('#toolAnchor').selectOption('60');
 assert.equal(await evaluate(()=>previewProject?.flashes.at(-1).d),4,await el('#moveStatus').innerText());
 await key('Escape');assert.equal(await evaluate(()=>previewProject),null);
 await click('#applyTool');
 assert.deepEqual(await evaluate(()=>[doc.flashes.at(-1).d,doc.clips[3].keys.rot[1]]),[4,[60,8]]);
 await click('#undo');assert.deepEqual(await evaluate(()=>doc),original)
});

test('从实际片内范围复制运镜到另一段，原处冲突不写入，保存重开保留段插值',async t=>{
 const ui=await editor(t);
 const {page,el,evaluate,click,jump,save,load}=ui;
 const before=await evaluate(()=>doc);
 await click('[data-panel="tools"]');await click('#composeTool');await click('#captureGroup');
 await el('#sceneName').fill('运镜复用');
 await click('#dialog details summary');await el('#captureMotion').selectOption('curves');
 await el('#captureFrom').fill('27');await el('#captureTo').fill('60');await click('#captureSave');
 await click('#previewTool');assert.match(await el('#moveStatus').innerText(),/冲突/);
 assert.deepEqual(await evaluate(()=>doc),before);
 await jump(375);
 await click('#previewTool');
 const curve=await evaluate(()=>previewProject?.clips[4].keys);
 assert.deepEqual(curve?.x,[[15,-55,{mode:'smooth'}],[45,48,{mode:'smooth'}]],await el('#moveStatus').innerText());
 assert.deepEqual(curve.scale.map(p=>p[0]),[12,44]);
 await click('#applyTool');assert.deepEqual(await evaluate(()=>doc.clips[4].keys),curve);
 const path=await save();await page.reload();await load(path);
 assert.deepEqual(await evaluate(()=>doc.clips[4].keys),curve)
});
