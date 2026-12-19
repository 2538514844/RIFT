const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {file}=require('./fixtures.cjs');
const pan=require('../examples/gentle.rift-tool.json');
const flash=require('../examples/flash.rift-tool.json');
const json=t=>({name:'tool.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(t))});

test('按声明生成滑杆、数值框和单位，非法步长清除草稿并阻止应用与预设',async t=>{
 const {el,evaluate,click,key,page}=await editor(t);
 const importFile=def=>el('#toolFile').setInputFiles(json(def));
 const check=async(id,min,max,step,value)=>{
  assert.deepEqual(await el(id).evaluate(x=>[x.min,x.max,x.step,x.value]),[min,max,step,value].map(String))
 };
 await click('[data-panel="tools"]');
 await importFile({...pan,parameters:[...pan.parameters].reverse()});
 await el('#value-strength').waitFor();
 for(const field of ['#param-strength','#value-strength'])await check(field,10,90,5,50);
 assert.match(await el('#value-strength').locator('..').textContent(),/%/);
 assert.match(await el('#value-pivot').locator('..').textContent(),/px/);
 for(const n of [10,90,51]){
  await el('#value-strength').fill(String(n));
  assert.equal(await evaluate(()=>live(sel()).keys.x[1][1]),n===51?-55:-55*n/100);
  assert.equal(await el('#applyTool').isDisabled(),n===51)
 }
 assert.match(await el('#moveStatus').innerText(),/步长/);
 await click('#managePresets');await el('#presetName').fill('错误步长');await click('#savePreset');
 assert.ok(await el('#savePreset').isVisible());await key('Escape');
 await importFile({schema:'rift-preset/1',name:'坏预设',tool:pan.id,values:{strength:51,fixed:false,pivot:0}});
 await page.locator('#toast').filter({hasText:'步长'}).waitFor();
 assert.equal(await page.locator('#presetList option').count(),1);
 await click('#resetTool');await click('#previewTool');
 assert.equal(await evaluate(()=>live(sel()).keys.x[1][1]),-27.5);
 await key('Escape');
 await el('#firstMask').setInputFiles(file('mask.png'));
 await page.waitForFunction(()=>!mediaJob&&$('toolSelect').value==='background-flash');
 const tool=structuredClone(flash);
 Object.assign(tool.parameters[0],{id:'frames',step:2,default:3,label:'保留时间'});
 Object.assign(tool.parameters[1],{id:'shade',label:'底色'});
 tool.action.duration='frames';tool.action.color='shade';tool.parameters.reverse();
 await importFile(tool);
 await page.waitForFunction(()=>$('toolSelect').value==='short-flash');
 assert.equal(await el('[for=subjectColor]').innerText(),'底色');
 for(const field of ['#subjectLength','#subjectFrames'])await check(field,1,15,2,3);
 for(const n of [1,15,4]){
  await el('#subjectFrames').fill(String(n));
  assert.equal(await evaluate(()=>previewProject?.flashes.at(-1).d??null),n===4?null:n);
  assert.equal(await el('#applyTool').isDisabled(),n===4)
 }
 await click('#resetTool');await click('#applyTool');
 assert.equal(await evaluate(()=>doc.flashes[0].d),3);
 await click('#undo');assert.equal(await evaluate(()=>doc.flashes),undefined)
});
