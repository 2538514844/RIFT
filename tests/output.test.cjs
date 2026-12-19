const test=require('node:test');
const assert=require('node:assert/strict');
const createBlobStore=require('../ui/src/blob-store.js');
test('分块封装可回写文件头、跨块修改和乱序补齐，结束后释放源数据',async()=>{
 const store=createBlobStore(),expected=new Uint8Array(10003);
 function write(position,n,v){
  const data=new Uint8Array(n).fill(v);
  store.write({position,data});expected.set(data,position);data.fill(0)
 }
 write(1000,500,35);assert.throws(()=>store.finish('video/mp4'),/不连续/);
 write(0,1000,20);write(1500,8000,75);write(10,3000,66);write(9500,503,9);
 let rand=10;
 for(let i=0;i<100;i++){
  rand=rand*16807%2147483647;
  write(rand%8999,rand%1000+1,i+5)
 }
 assert.equal(store.size,10003);
 const blob=store.finish('video/mp4');
 store.clear();
 assert.equal(store.size,0);assert.equal(blob.type,'video/mp4');
 assert.deepEqual(new Uint8Array(await blob.arrayBuffer()),expected)
});
