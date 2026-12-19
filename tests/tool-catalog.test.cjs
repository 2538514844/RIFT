const test=require('node:test');
const assert=require('node:assert/strict');
const catalog=require('../ui/src/tool-catalog.js');
const tools=require('../ui/src/tool-engine.js');
const pan=require('../examples/gentle.rift-tool.json');
const zoom=require('../examples/soft-zoom.rift-tool.json');
const invalid=require('../examples/invalid.rift-tool.json');
const sample=require('../examples/smooth-sync.rift-tool.json');
const old={schema:'rift-preset/1',name:'旧预设',tool:pan.id,values:tools.defaults(pan)};

test('一项记录或一个列表损坏仍可恢复其余工具、收藏、禁用和旧预设',()=>{
 const box=catalog.create();
 const state={
  tools:[invalid,pan,{schema:'rift-group/2'},sample,pan],
  presets:[{...old,name:''},null,old,{...old,tool:'unknown'}],
  favorites:['missing',pan.id],disabled:['move-keys']
 };
 assert.equal(box.restore(JSON.stringify(state)),7);
 assert.deepEqual(box.state(),{tools:[pan,sample],presets:[old],favorites:[pan.id],disabled:['move-keys']});
 const partial=catalog.create();
 assert.equal(partial.restore(JSON.stringify({tools:null,presets:'broken',disabled:17,favorites:['move-keys']})),3);
 assert.deepEqual([...partial.favorites],['move-keys']);
 assert.equal(partial.restore('{'),1);assert.equal(partial.restore('null'),1);
 assert.equal(partial.restore(null),0);
 box.remove('move-keys');assert.ok(box.catalog.has('move-keys'));
 box.remove(pan.id);
 assert.deepEqual(box.state(),{tools:[sample],presets:[],disabled:['move-keys'],favorites:[]})
});

test('旧预设保持兼容，新预设核对同 ID 工具的动作、属性、插入点和组合顺序',()=>{
 const box=catalog.create();box.addTool(pan);box.addPreset(old);
 const saved=tools.preset(zoom,'一半',{strength:50});
 assert.equal(saved.schema,'rift-preset/2');
 const renamed=structuredClone(zoom);
 renamed.name='新名称';renamed.parameters[0].label='新标签';
 renamed.action={axis:'scale',type:'scale',amount:'strength'};
 assert.deepEqual(tools.checkPreset(renamed,saved),saved);
 renamed.action.axis='x';renamed.capabilities=['write.x'];
 assert.throws(()=>tools.checkPreset(renamed,saved),/动作/);
 const pulse=structuredClone(tools.builtins[2]),preset=tools.preset(pulse,'试用',tools.defaults(pulse));
 pulse.action.points[1][1]=35;assert.throws(()=>tools.checkPreset(pulse,preset),/动作/);
 const pair=tools.preset(sample,'双轴',tools.defaults(sample)),changed=structuredClone(sample);
 changed.steps[0].steps.reverse();
 assert.throws(()=>tools.checkPreset(changed,pair),/动作/);
 for(const p of [{...saved,extra:1},{...saved,schema:'rift-preset/3'},{...saved,binding:[]},{...saved,values:{strength:51}}])
  assert.throws(()=>tools.checkPreset(zoom,p));
 box.addTool(sample);box.addPreset(pair);
 const restored=catalog.create();assert.equal(restored.restore(JSON.stringify(box.state())),0);
 assert.deepEqual(restored.state(),box.state())
});
