// Snapshot payloads belong to the editor. Never clone decoded media into history.
function createHistory(limit=80,mediaBudget=640*1024**2){
 const past=[],future=[];
 return {
  get canUndo(){return past.length>0},
  get canRedo(){return future.length>0},
  clear(){past.length=future.length=0},
  push(value){
   past.push(value);
   if(past.length>limit)past.shift();
   // Count a shared asset once, even when it appears in dozens of snapshots.
   const seen=new Set();
   let cost=0;
   for(let i=past.length-1;i>=0;i--){
    for(const a of past[i].pool||[]){
     if(seen.has(a))continue;
     seen.add(a);
     cost+=a.audio?.bytes||0;
     if(a.img)cost+=(a.width||0)*(a.height||0)*4+a.src.length
    }
    if(cost>mediaBudget){past.splice(0,Math.min(i+1,past.length-1));break}
   }
   future.length=0
  },
  step(back,snapshot){
   const from=back?past:future, to=back?future:past;
   if(!from.length)return;
   to.push(snapshot(from.at(-1)));
   return from.pop()
  }
 }
}
if(typeof module!=='undefined')module.exports=createHistory;
