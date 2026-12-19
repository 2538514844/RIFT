const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {resolve}=require('node:path');
const createHistory=require('../ui/src/history.js');

test('历史截断、撤销、重做与分支，保留素材引用',()=>{
 const h=createHistory(2),media={pixels:new Uint8Array(100)};
 const snap=n=>({n,media});
 assert.equal(h.step(true,()=>assert.fail()),undefined);
 h.push(snap(1));h.push(snap(2));h.push(snap(3));
 assert.equal(h.step(true,()=>snap(4)).n,3);
 assert.equal(h.step(true,()=>snap(3)).n,2);
 assert.equal(h.canUndo,false);
 assert.equal(h.step(false,()=>snap(2)).media,media);
 assert.ok(h.canRedo);
 h.push(snap(3));assert.equal(h.canRedo,false);
 h.clear();assert.equal(h.canUndo,false)
});

test('所有脚本按顺序装配一次，离线版已内联依赖',()=>{
 const read=p=>fs.readFileSync(resolve(__dirname,'..',p),'utf8');
 const scripts=Array.from(read('ui/index.html').matchAll(/<script src="src\/(.+?)"><\/script>/g),m=>m[1]);
 assert.equal(scripts.at(-1),'editor.js');
 assert.deepEqual(scripts.sort(),fs.readdirSync(resolve(__dirname,'../ui/src')).filter(n=>n.endsWith('.js')).sort());
 const built=read('RIFT.html');
 assert.doesNotMatch(built,/<script src=|<link rel="stylesheet"/);
 for(const name of scripts){
  const source=read('ui/src/'+name);
  assert.ok(built.includes(source.split('\n')[0]),name);
  if(!name.endsWith('-ui.js')&&!['editor.js','tools.js'].includes(name)){
   assert.doesNotMatch(source,/\bdocument\.(?:getElementById|querySelector)\b/,name)
  }
 }
});
