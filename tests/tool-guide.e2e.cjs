const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const example=require('../examples/soft-zoom.rift-tool.json');
test('开发规范 · 复制声明、改 ID 和名称，离线导入与验收',async t=>{
 const {page,el,evaluate,click,save,load,key}=await editor(t);
 const original=await evaluate(()=>doc);
 await click('[data-panel="tools"]');
 const data={...example,id:'my-push',name:'我的轻推'};
 await el('#toolFile').setInputFiles({name:'my-push.rift-tool.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
 await page.waitForFunction(()=>$('toolSelect').value==='my-push');
 await click('#previewTool');
 assert.equal(await evaluate(()=>live(sel()).keys.scale[1][1]),110.5);
 assert.deepEqual(await evaluate(()=>doc),original);
 await key('Escape');assert.equal(await evaluate(()=>previewClip),null);
 await click('#applyTool');const expected=await evaluate(()=>doc);
 assert.deepEqual(expected.clips[3].keys.scale,[[0,104],[27,110.5],[59,104],[89,117],[119,104]]);
 assert.deepEqual(expected.clips[3].keys.x,original.clips[3].keys.x);
 await click('#undo');assert.deepEqual(await evaluate(()=>doc),original);
 await click('#redo');const file=await save();
 await page.reload();await load(file);assert.deepEqual(await evaluate(()=>doc),expected)
});
