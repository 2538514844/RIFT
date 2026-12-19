const test=require('node:test');
const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {editor}=require('./browser.cjs');
const tools=require('../ui/src/tool-engine.js');
const pan=require('../examples/gentle.rift-tool.json');
const zoom=require('../examples/soft-zoom.rift-tool.json');
const sample=require('../examples/smooth-sync.rift-tool.json');
const old={schema:'rift-preset/1',name:'旧四成',tool:pan.id,values:{strength:40,fixed:false,pivot:0}};
const storage='rift.toolbox.v1';
const json=entry=>({name:'input.json',mimeType:'application/json',buffer:Buffer.from(typeof entry==='string'?entry:JSON.stringify(entry))});
const tab='[data-panel="tools"]';

test('损坏列表、定义和预设隔离，旧预设可预览，新预设与同 ID 的不同动作不混用',async t=>{
 const {page,el,evaluate,click,key,save,load}=await editor(t);
 const original=await evaluate(()=>doc);
 const state={tools:[{...pan,schema:'rift-tool/5'},pan,sample],presets:[{...old,name:''},old],disabled:null,favorites:[pan.id]};
 await evaluate(([key,val])=>localStorage.setItem(key,JSON.stringify(val)),[storage,state]);
 await page.reload();await click(tab);
 assert.match(await el('#toast').innerText(),/跳过 3/);
 assert.equal(await el('#toolSelect').inputValue(),pan.id);
 await el('#presetList').selectOption({label:'旧四成'});
 assert.equal(await evaluate(()=>live(sel()).keys.x[1][1]),-22);
 await click('#managePresets');await el('#presetName').fill('新四成');await click('#savePreset');
 await click('#managePresets');
 const [download]=await Promise.all([page.waitForEvent('download'),click('[data-preset="1"]')]);
 const preset=JSON.parse(await readFile(await download.path()));
 assert.equal(preset.schema,'rift-preset/2');assert.deepEqual(preset.values,old.values);
 await click('#applyTool');const changed=await evaluate(()=>doc);
 assert.equal(changed.clips[3].keys.x[1][1],-22);
 const project=await save();
 await click('#undo');assert.deepEqual(await evaluate(()=>doc),original);
 await click('#manageTools');await click('[data-remove="'+pan.id+'"]');await click('#confirmRemove');
 const replacement={...zoom,id:pan.id};
 await el('#toolFile').setInputFiles(json(replacement));await page.waitForFunction(id=>$('toolSelect').value===id,pan.id);
 await el('#toolFile').setInputFiles(json(preset));await page.locator('#toast').filter({hasText:'动作'}).waitFor();
 assert.equal(await page.locator('#presetList option').count(),1);
 await click('#previewTool');await key('Escape');
 assert.equal(await evaluate(()=>previewClip),null);
 await load(project);assert.deepEqual(await evaluate(()=>doc),changed)
});

test('非法权限、版本、文件大小、坏存储和运算故障均可恢复，不写历史',async t=>{
 const {page,el,evaluate,click,key}=await editor(t);
 await evaluate(key=>localStorage.setItem(key,'{坏数据'),storage);
 await page.reload();await click(tab);
 const initial=await evaluate(()=>doc);
 const wrong=structuredClone(sample);wrong.steps[0].steps[0].capabilities.push('write.background');
 const rejected=[
  [{...sample,capabilities:['write.x']},'能力'],[wrong,'能力'],
  [{...pan,script:'text'},'字段'],[{...pan,schema:'rift-tool/0'},'版本'],
  [{...old,schema:'rift-preset/3'},'版本'],['x'.repeat(65537),'64'],['{','JSON']
 ];
 for(const [input,text] of rejected){
  await evaluate(()=>$('toast').hidden=true);
  await el('#toolFile').setInputFiles(json(input));
  await page.locator('#toast').filter({hasText:text}).waitFor();
  assert.equal(await page.locator('#toolSelect option').count(),3)
 }
 await evaluate(()=>{
  Storage.prototype.setItem=()=>{throw new Error('存储已满')};
  const original=RiftTools.preview;
  RiftTools.preview=(...args)=>{if(args[3].id==='gentle-pan')throw Error('模拟运算失败');return original(...args)}
 });
 await el('#toolFile').setInputFiles(json(pan));
 await page.locator('#toast').filter({hasText:'无法写入'}).waitFor();
 assert.match(await el('#moveStatus').innerText(),/模拟运算失败/);
 assert.ok(await el('#applyTool').isDisabled());
 await click('#manageTools');
 assert.match(await el('.tool-entry').innerText(),/仅修改/);
 const [d]=await Promise.all([page.waitForEvent('download'),click('[data-save="gentle-pan"]')]);
 assert.deepEqual(JSON.parse(await readFile(await d.path())),pan);
 await el('#toolSelect').selectOption('pan-amplitude');
 await key('p');assert.equal(await evaluate(()=>live(sel()).keys.x[1][1]),-27.5);
 await key('a');assert.equal(await evaluate(()=>sel().keys.x[1][1]),-27.5);
 await click('#undo');assert.ok(await el('#undo').isDisabled());
 assert.deepEqual(await evaluate(()=>doc),initial)
});

test('延迟导入和不可用的背景预设不改变当前工具参数，旧工具和旧预设可重导',async t=>{
 const {page,el,evaluate,click}=await editor(t);
 await click(tab);
 const initial=await evaluate(()=>doc);
 const flash=tools.builtins[3];
 await el('#toolFile').setInputFiles(json({schema:'rift-preset/1',tool:flash.id,name:'白色',values:{duration:6,color:'#ffffff'}}));
 await page.locator('#toast').filter({hasText:'白色'}).waitFor();
 assert.equal(await el('#value-offset').inputValue(),'0');
 await evaluate(()=>{
  const text=File.prototype.text;
  File.prototype.text=function(){
   File.prototype.text=text;
   return new Promise(resolve=>window.finishRead=()=>resolve(text.call(this)))
  }
 });
 await el('#toolFile').setInputFiles(json(pan));
 await page.waitForFunction(()=>window.finishRead);
 await el('#toolSelect').selectOption('pan-amplitude');await el('#value-amount').fill('35');
 await evaluate(()=>window.finishRead());
 await page.locator('#toast').filter({hasText:pan.name}).waitFor();
 assert.equal(await el('#toolSelect').inputValue(),'pan-amplitude');
 assert.equal(await el('#value-amount').inputValue(),'35');
 assert.equal(await evaluate(()=>live(sel()).keys.x[1][1]),-19.25);
 await el('#toolFile').setInputFiles(json(old));await page.waitForFunction(()=>$('value-strength')?.value==='40');
 assert.equal(await evaluate(()=>live(sel()).keys.x[1][1]),-22);
 assert.deepEqual(await evaluate(()=>doc),initial)
});

test('各历史工程格式在 0.6.4 打开、应用工具、保存重开，未知版本保留当前编辑',async t=>{
 const {page,el,click,evaluate,save,load}=await editor(t,1366,768);
 for(const schema of ['rift-ui/0.1','rift-ui/0.3.1','rift-ui/0.5','rift-ui/0.5.8','rift-ui/0.5.9','rift-ui/0.5.10']){
  const doc=await evaluate(schema=>{
   let d=seed();
   if(schema!=='rift-ui/0.1')d=Tracks.place(d,{lane:'fx',id:4},240,null).doc;
   d.schema=schema;
   if(Layers.supports(d,1))d.clips[3].pose={rot:-6,scale:112};
   if(Layers.supports(d,2))d.clips[3].mask={...MaskModel.create('ellipse'),follow:d.parts[0].id};
   if(Layers.supports(d,3))d.lanes={video:['ov'],text:['t','t2'],audio:['a1','a2']};
   return d
  },schema);
  await load(json({doc,assets:[],playhead:285}));
  assert.deepEqual(await evaluate(()=>sel().id),doc.parts?.[0].id||4);
  assert.equal(await evaluate(()=>doc.schema),schema);
  await click(tab);await el('#toolSelect').selectOption('pan-amplitude');
  await el('#rangeStart').fill('27');await el('#rangeEnd').fill('60');await click('#applyTool');
  assert.equal(await evaluate(()=>sel().keys.x[1][1]),-27.5);
  const state=await evaluate(()=>doc),project=await save();
  assert.equal(state.schema,schema);
  await page.reload();await load(project);
  assert.deepEqual(await evaluate(()=>doc),state);
  await load(json({doc:{...state,schema:'rift-ui/9.9'},assets:[],playhead:0}));
  assert.deepEqual(await evaluate(()=>doc),state);
  assert.match(await el('#toast').innerText(),/保留/)
 }
});
