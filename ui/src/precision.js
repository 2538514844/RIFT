// Pure native-frame planning and validation. No access to files or model code.
const Precision=(()=>{
 const VM=typeof module==='undefined'?VideoMatte:require('./video-matte.js');
 const TM=typeof module==='undefined'?TimeMap:require('./time-map.js');
 const M=typeof module==='undefined'?MaskModel:require('./mask.js');
 const E=typeof module==='undefined'?EditModel:require('./edit-model.js');
 function range(c,a,origin,seconds=0,existing){
  const count=TM.count(a),rate=TM.ratio(a);
  if(!Number.isInteger(origin)||origin<0||origin>=count)throw Error('当前源帧不可用');
  let first=origin,last=origin;
  // Include all native frames inside the source intervals, even when the
  // composition is 30 fps and the last 60 fps sample is never displayed.
  for(let i=0;i<c.d;i++){
   const [x,y]=TM.bounds(c,i),n=TM.frame(c,i,a);
   first=Math.min(first,n,Math.floor(Math.min(x,y)*rate+1e-8));
   last=Math.max(last,n,Math.ceil(Math.max(x,y)*rate-1e-8)-1)
  }
  first=Math.max(0,first);last=Math.min(count-1,last);
  if(seconds){
   const length=Math.max(1,Math.round(a.fps*seconds));
   first=Math.max(first,Math.min(origin-Math.floor(length/2),last-length+1));
   last=Math.min(last,first+length-1)
  }
  for(const s of existing?.samples||[])if(VM.manual(s)){
   if(s[0]<origin)first=Math.max(first,s[0]+1);
   if(s[0]>origin)last=Math.min(last,s[0]-1)
  }
  return {w:a.width,h:a.height,fps:a.fps,nativeFrames:count,first,last,origin}
 }
 function drag(start,end,w,h){
  const [a,b]=start,[c,d]=end;
  const x=v=>Math.max(0,Math.min(w,Math.round(v))),y=v=>Math.max(0,Math.min(h,Math.round(v)));
  const box=[x(Math.min(a,c)),y(Math.min(b,d)),x(Math.max(a,c)),y(Math.max(b,d))];
  if(!box.every(Number.isInteger)||Math.min(box[2]-box[0],box[3]-box[1])<4)
   throw Error('拖一个框，把主体的头、手脚和身体一起框住');
  return box
 }
 function draft(config,existing=null){
  const {w,h,first,last,origin}=config;
  const track=existing||{v:3,w,h,samples:[]};
  if(track.w!==w||track.h!==h||track.v!==3)throw Error('原片尺寸与跟踪数据不符');
  const records=new Map();
  let total=0;
  function add(row){
   if(!Array.isArray(row)||row[0]<first||row[0]>last||records.has(row[0])||
     (row[0]===origin)!==(row[1]==='anchor')||row[1]==='hidden'||
     !VM.valid({v:3,w,h,samples:[row]}))throw Error('分析器返回的源帧无效');
   total+=row[3].length;
   if(total>128*1024**2)throw Error('原片透明度数据过大，请缩短范围');
   records.set(row[0],row)
  }
  function finish(){
   if(records.size!==last-first+1)throw Error('尚有源帧未完成分析');
   const result=VM.replace(track,[...records.values()]);
   if(!VM.valid(result))throw Error('无法保存全部原片轮廓，请缩短分析范围');
   return result
  }
  return {records,add,finish}
 }
 function checks(track){
  const groups=[];
  for(const [n,state,score] of track.samples){
   if(!['lost','found','review'].includes(state))continue;
   const last=groups.at(-1);
   if(last&&n===last.end+1&&last.state===state){
    last.end=n;
    if(score<last.score){last.score=score;last.at=n}
   }else groups.push({start:n,end:n,state,at:n,score})
  }
  return groups
 }
 function layer(doc,ref,track,origin,layout,replace=false){
  const p=E.item(doc,ref);
  if(!p||p.source!==ref.source||p.start!==ref.start||p.d!==ref.d||doc.lock[p.lane]||doc.hide[p.lane])
   return {error:'原片段已变动、被锁定或隐藏，请检查后重新选择'};
  if(!VM.isTrack(track)||!VM.valid(track)||!VM.at(track,origin)?.[3])return {error:'起始帧没有可见主体'};
  if(replace&&(p.source.mask?.track?.v!==3||track.v!==3))return {error:'只能在原片轮廓上续算'};
  const key=p.lane==='v'?'clips':'parts';
  const base=replace?p.source.mask:M.create('polygon');
  const source={...p.source,mask:{...base,region:VM.region(track,origin),track}};
  const temp={...doc,[key]:doc[key].map(c=>c===p.source?source:c)};
  if(replace)return {doc:temp,item:E.item(temp,ref)};
  const result=E.isolate(temp,p,layout);
  if(result.error)return result;
  const saved=result.doc;
  // isolate() ordinarily clears the source mask. A new AI layer is additive.
  saved[key]=saved[key].map(c=>c.id===p.id?p.source:c);
  saved.lanes={...saved.lanes,names:{...saved.lanes.names,[result.item.lane]:'主体'}};
  return {...result,doc:saved}
 }
 return {range,drag,draft,checks,layer}
})();
if(typeof module!=='undefined')module.exports=Precision;
