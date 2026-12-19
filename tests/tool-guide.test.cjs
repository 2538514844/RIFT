const test=require('node:test');
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {spawnSync}=require('node:child_process');
const checkFile=require('./check-tool.cjs');
const ToolRuntime=require('../ui/src/tool-runtime.js');
const Tools=require('../ui/src/tool-engine.js');
const {seed,validate}=require('../ui/src/model.js');
const example=require('../examples/soft-zoom.rift-tool.json');

test('按开发规范复制工具，不改宿主即可使用、取消、重置和提交',()=>{
 const info=checkFile(resolve(__dirname,'../examples/soft-zoom.rift-tool.json'));
 assert.deepEqual(info.values,{strength:50});
 const copy={...structuredClone(example),id:'my-push',name:'我的轻推'};
 const host=ToolRuntime.create(),doc=seed(),range={clipId:4,start:27,end:61,axes:['scale']};
 const stage=amount=>host.stage(doc,range,45,copy,{strength:amount});
 const first=stage(0);assert.equal(first.clip.keys.scale[1][1],100);
 host.discard(first);assert.ok(host.commit(doc,range,first).error);
 assert.equal(stage(100).changed,false);
 assert.ok(stage(51).error);
 const draft=host.stage(doc,range,45,copy,Tools.defaults(copy));
 const next=host.commit(doc,range,draft);
 assert.deepEqual(next.doc.clips[3].keys.scale,[[0,104],[27,110.5],[59,104],[89,117],[119,104]]);
 assert.deepEqual(doc,seed());assert.ok(validate(next.doc,[]));
 assert.deepEqual(next.doc.clips[3].keys.x,doc.clips[3].keys.x);
 doc.lock.fx=true;assert.ok(stage(50).error)
});
test('工具检查命令给出明确的成功、失败退出码和诊断',()=>{
 for(const [name,code] of [['soft-zoom',0],['gentle',0],['flash',0],['invalid',1]]){
  const res=spawnSync(process.execPath,[resolve(__dirname,'check-tool.cjs'),resolve(__dirname,'../examples/'+name+'.rift-tool.json')],{encoding:'utf8',windowsHide:true});
  assert.equal(res.status,code);
  if(code)assert.match(res.stderr,/能力/);
  else assert.ok(JSON.parse(res.stdout).id)
 }
});
