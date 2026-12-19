const test=require('node:test');
const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {editor}=require('./browser.cjs');
const sample=require('../examples/smooth-sync.rift-tool.json');

test('柔和卡点逐步预览、参数、失效、整组应用、一次撤销与预设重开',async t=>{
 const {page,el,evaluate,click,save,load,key}=await editor(t);
 const original=await evaluate(()=>doc),liveKeys=()=>evaluate(()=>live(sel()).keys);
 const range=()=>evaluate(()=>[$('rangeStart').value,$('rangeEnd').value]);
 await click('[data-panel="tools"]');await click('#composeTool');await click('#sampleGroup');
 assert.equal(await el('#toolSelect').inputValue(),sample.id);
 assert.deepEqual(await range(),['27','60']);
 assert.equal(await el('#frames-x').innerText(),'30、60');
 await click('[data-preview-step="0"]');
 assert.deepEqual((await liveKeys()).x[1],[30,-27.5]);
 assert.deepEqual((await liveKeys()).scale[1],[27,121]);
 assert.ok(await el('#applyTool').isDisabled());
 await key('a');assert.deepEqual(await evaluate(()=>doc),original);
 await click('[data-preview-step="1"]');
 assert.deepEqual((await liveKeys()).scale[1],[27,110.5]);
 assert.ok(await el('#applyTool').isDisabled());
 await click('#previewTool');
 assert.deepEqual((await liveKeys()).scale[1],[25,110.5]);
 assert.deepEqual((await liveKeys()).x[1],[28,-27.5]);
 assert.deepEqual(await evaluate(()=>doc),original);
 await key('Escape');assert.deepEqual(await liveKeys(),original.clips[3].keys);
 await el('#rangeStart').fill('0');assert.ok(await el('#applyTool').isDisabled());
 assert.match(await el('#moveStatus').innerText(),/第 3 步/);
 await el('#rangeStart').fill('27');await click('#previewTool');
 await click('[data-lock="fx"]');assert.ok(await el('#applyTool').isDisabled());
 assert.equal(await evaluate(()=>previewClip),null);
 await click('[data-lock="fx"]');await click('#applyTool');
 const baked=await evaluate(()=>doc);
 assert.deepEqual(baked.clips[3].keys.scale.slice(1,3),[[25,110.5],[57,104]]);
 assert.deepEqual(baked.clips[3].keys.x.slice(1,3),[[28,-27.5],[58,24]]);
 assert.deepEqual(await range(),['25','58']);
 await click('#undo');assert.deepEqual(await liveKeys(),original.clips[3].keys);
 await click('#redo');assert.deepEqual(await evaluate(()=>doc),baked);
 const project=await save();
 await el('#value-s1-strength').fill('40');await el('#value-s3-offset').fill('-1');
 await click('#managePresets');await el('#presetName').fill('轻一点');await click('#savePreset');
 await page.reload();await click('[data-panel="tools"]');await el('#toolSelect').selectOption(sample.id);
 await el('#presetList').selectOption({label:'轻一点'});
 assert.deepEqual((await liveKeys()).x[1],[29,-22]);
 assert.deepEqual((await liveKeys()).scale[1],[26,110.5]);
 await el('#toolSelect').selectOption('pan-amplitude');
 assert.equal(await evaluate(()=>previewClip),null);
 await load(project);assert.deepEqual(await evaluate(()=>doc),baked);
 await page.setViewportSize({width:390,height:844});await click('[data-dock=right]');await click('[data-panel="tools"]');
 await el('#toolSelect').selectOption(sample.id);
 assert.equal(await evaluate(()=>{
  const r=$('resizeTimeline').getBoundingClientRect();
  return document.elementFromPoint(innerWidth/2,r.y+2)?.closest('.right')!==null
 }),true);
 await click('#previewTool');await key('Escape');
 assert.equal(await evaluate(()=>previewClip),null)
});

test('自己组合、调换步骤、嵌套、导出后移除原工具，换空工具箱重导',async t=>{
 const {page,el,evaluate,click,key}=await editor(t);
 const original=await evaluate(()=>doc);
 await click('[data-panel="tools"]');await el('#toolSelect').selectOption('pan-pulse');
 await click('#composeTool');await el('#groupName').fill('鼓点轻晃');
 await click('#addGroupStep');
 await page.locator('.group-row').last().locator('[title="删除这一步"]').click();
 const up=page.locator('.group-row').last().locator('[title="上移一步"]');
 await up.click();assert.ok(await el('#saveGroup').isDisabled());
 await up.click();await click('#saveGroup');
 const first=await el('#toolSelect').inputValue();
 await click('#previewTool');assert.deepEqual(await evaluate(()=>live(sel()).keys.x.slice(2,5)),[[39,0],[45,24],[51,0]]);
 await click('#applyTool');assert.deepEqual(await evaluate(()=>sel().keys.x[1]),[30,-55]);
 await click('#undo');assert.deepEqual(await evaluate(()=>doc),original);
 await click('#composeTool');await el('#groupName').fill('再减半');await click('#saveGroup');
 const nested=await el('#toolSelect').inputValue();
 await click('#manageTools');
 const [download]=await Promise.all([page.waitForEvent('download'),click('[data-save="'+nested+'"]')]);
 const path=await download.path();
 const def=JSON.parse(await readFile(path));
 assert.equal(def.steps[0].schema,'rift-group/1');
 assert.equal(def.steps[0].id,first);
 await click('#manageTools');await click('[data-remove="'+first+'"]');await click('#confirmRemove');
 await click('#previewTool');assert.deepEqual(await evaluate(()=>live(sel()).keys.x[3]),[45,12]);
 await key('Escape');
 await evaluate(()=>localStorage.clear());await page.reload();await click('[data-panel="tools"]');
 await el('#toolFile').setInputFiles(path);
 await page.waitForFunction(id=>$('toolSelect').value===id,nested);
 await el('#param-s2-useCenter').check();
 assert.ok(await el('#value-s2-center').isVisible());
 assert.ok(await el('#value-s3-center').isHidden());
 await click('#resetTool');await click('#applyTool');
 assert.deepEqual(await evaluate(()=>sel().keys.x[3]),[45,12]);
 await click('#undo');assert.deepEqual(await evaluate(()=>doc),original);
 assert.ok(await el('#undo').isDisabled())
});

test('重复步骤的不同参数可另存为预设再嵌套，刷新前后相同',async t=>{
 const {el,click,evaluate,page}=await editor(t);
 await click('[data-panel="tools"]');await el('#toolSelect').selectOption('pan-amplitude');
 await click('#composeTool');await el('#groupName').fill('横移两次');await click('#saveGroup');
 await el('#value-s1-amount').fill('30');await el('#value-s2-amount').fill('80');
 assert.equal(await evaluate(()=>live(sel()).keys.x[1][1]),-13.2);
 await click('#managePresets');await el('#presetName').fill('先三再八');await click('#savePreset');
 await click('#composeTool');await el('#groupName').fill('复用横移两次');
 await el('.group-row select').selectOption({label:'横移两次 · 先三再八'});
 await click('#saveGroup');const id=await el('#toolSelect').inputValue();
 for(const refresh of [false,true]){
  if(refresh){await page.reload();await click('[data-panel="tools"]');await el('#toolSelect').selectOption(id)}
  assert.equal(await el('#value-s1-amount').inputValue(),'30');
  assert.equal(await el('#value-s2-amount').inputValue(),'80');
  await click('#previewTool');assert.equal(await evaluate(()=>live(sel()).keys.x[1][1]),-6.6)
 }
});
