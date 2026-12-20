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
 // Compare support as sparse segments, not fully expanded 4K images. A new
 // automatic pass may drift onto the background while scoring itself highly.
 function agreement(track,a,b){
  const runs=alpha=>VM.visibleRuns({w:track.w,h:track.h,alpha});
  const x=runs(a[3]),y=runs(b[3]);
  const area=r=>r.reduce((n,value,i)=>i%2?n+value:n,0);
  let overlap=0;
  for(let i=0,j=0;i<x.length&&j<y.length;){
   const r=x[i]+x[i+1],s=y[j]+y[j+1];
   overlap+=Math.max(0,Math.min(r,s)-Math.max(x[i],y[j]));
   if(r<=s)i+=2;
   if(s<=r)j+=2
  }
  return overlap/Math.max(1,area(x)+area(y)-overlap)
 }
 function revise(track,row){
  const before=VM.at(track,row[0]);
  if(!before||row[1]==='anchor')return row;
  if(VM.manual(before))return before;
  if(!before[3])return row[1]==='review'&&row[2]<55?before:row;
  if(!row[3])return before[2]>=75?before:row;
  if(before[2]>=row[2]+8||before[1]==='auto'&&row[1]==='review')return before;
  if(before[3]===row[3])return row;
  const fit=agreement(track,before,row);
  if(fit<.63&&before[2]>=45)return [before[0],'review',Math.min(65,before[2]),before[3]];
  return row
 }
 function draft(config,existing=null){
  const {w,h,first,last,origin}=config;
  const track=existing||{v:3,w,h,samples:[]};
  if(track.w!==w||track.h!==h||track.v!==3)throw Error('原片尺寸与跟踪数据不符');
  const records=new Map(),inclusive=new Map();
  let total=0,extra=0;
  function add(row,alternate){
   if(!Array.isArray(row)||row[0]<first||row[0]>last||records.has(row[0])||
     (row[0]===origin)!==(row[1]==='anchor')||row[1]==='hidden'||
     !VM.valid({v:3,w,h,samples:[row]}))throw Error('分析器返回的源帧无效');
   total+=row[3].length;
   if(total>128*1024**2)throw Error('原片透明度数据过大，请缩短范围');
   if(alternate!==undefined){
    const alt=[...row.slice(0,3),alternate];
    if(!row[3]||!VM.valid({v:3,w,h,samples:[alt]}))throw Error('手持物轮廓无效');
    extra+=alternate.length;
    if(extra>128*1024**2)throw Error('原片透明度数据过大，请缩短范围');
    inclusive.set(row[0],alt)
   }
   records.set(row[0],row)
  }
  function finish(withItems=false){
   if(records.size!==last-first+1)throw Error('尚有源帧未完成分析');
   const result=VM.replace(track,[...records.values()].map(s=>{
    const row=withItems?inclusive.get(s[0])||s:s;
    return existing?revise(track,row):row
   }));
   if(!VM.valid(result))throw Error('无法保存全部原片轮廓，请缩短分析范围');
   return result
  }
  return {records,inclusive,add,finish}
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
 // Locate a review crop without allocating another full-size bitmap.
 function focus(track,n){
  const {w,h}=track,rows=VM.visibleRuns(VM.region(track,n));
  if(!rows.length)return null;
  let left=w,right=0,top=h,bottom=0;
  for(let i=0;i<rows.length;i+=2){
   const start=rows[i],end=start+rows[i+1]-1;
   const y=Math.floor(start/w),z=Math.floor(end/w);
   left=Math.min(left,y===z?start%w:0);right=Math.max(right,y===z?end%w+1:w);
   top=Math.min(top,y);bottom=Math.max(bottom,z+1)
  }
  return [(left+right)/(2*w),(top+bottom)/(2*h)]
 }
 return {range,drag,draft,checks,layer,agreement,revise,focus}
})();
if(typeof module!=='undefined')module.exports=Precision;
