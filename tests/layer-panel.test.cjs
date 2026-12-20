const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('../ui/src/scene-fx.js'),M=require('../ui/src/model.js');
test('整轨跨层移动一次提交，拒绝越界与跨过锁轨',()=>{
 const d=M.seed(),original=structuredClone(d);
 const top=S.moveTo(d,'v',2).doc;
 assert.deepEqual(top.stack,['ov','t','v']);assert.deepEqual(d,original);
 assert.ok(M.validate(top,[]));
 assert.equal(S.moveTo(top,'v',2).doc,top);
 assert.deepEqual(S.moveTo(top,'v',0).doc.stack,['v','ov','t']);
 for(const [id,index] of [['missing',1],['t',-1],['t',NaN],['v',3]])assert.ok(S.moveTo(top,id,index).error);
 top.lock.t=true;
 assert.match(S.moveTo(top,'v',0).error,/锁/);
 assert.match(S.moveTo(top,'t',0).error,/锁/);
 assert.deepEqual(top.stack,['ov','t','v'])
});
