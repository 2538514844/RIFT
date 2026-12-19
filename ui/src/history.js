// Snapshot payloads belong to the editor. Never clone decoded media into history.
function createHistory(limit=80){
 const past=[],future=[];
 return {
  get canUndo(){return past.length>0},
  get canRedo(){return future.length>0},
  clear(){past.length=future.length=0},
  push(value){
   past.push(value);
   if(past.length>limit)past.shift();
   future.length=0
  },
  step(back,snapshot){
   const from=back?past:future, to=back?future:past;
   if(!from.length)return;
   to.push(snapshot());
   return from.pop()
  }
 }
}
if(typeof module!=='undefined')module.exports=createHistory;
