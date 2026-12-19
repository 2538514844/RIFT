// Containers can seek back to patch headers. Keep binary chunks as immutable Blob slices
// so finalization does not allocate another movie-sized JavaScript ArrayBuffer.
function createBlobStore(){
 let parts=[],size=0;
 function write({position,data}){
  if(!Number.isSafeInteger(position)||position<0||!(data instanceof Uint8Array))throw Error('无效的封装位置');
  if(!data.length)return;
  const end=position+data.length,block={start:position,end,blob:new Blob([data])};
  if(position>=size){parts.push(block);size=end;return}
  const next=[];
  let inserted=false;
  for(const p of parts){
   if(p.end<=position){next.push(p);continue}
   if(p.start<position)next.push({start:p.start,end:position,blob:p.blob.slice(0,position-p.start)});
   if(!inserted){next.push(block);inserted=true}
   if(p.start>=end)next.push(p);
   else if(p.end>end)next.push({start:end,end:p.end,blob:p.blob.slice(end-p.start)})
  }
  if(!inserted)next.push(block);
  size=Math.max(size,end);parts=next
 }
 function finish(type){
  let at=0;
  const chunks=[];
  for(const p of parts){
   if(p.start!==at)throw Error('视频数据块不连续');
   chunks.push(p.blob);at=p.end
  }
  if(!at||at!==size)throw Error('视频数据不完整');
  return new Blob(chunks,{type})
 }
 return {write,finish,clear(){parts=[];size=0},get size(){return size}}
}
if(typeof module!=='undefined')module.exports=createBlobStore;
