// Pure native-frame planning and validation. No access to files or model code.
const Precision=(()=>{
 const VM=typeof module==='undefined'?VideoMatte:require('./video-matte.js');
 const R=typeof module==='undefined'?MatteRecipe:require('./refine.js');
 const TM=typeof module==='undefined'?TimeMap:require('./time-map.js');
 const M=typeof module==='undefined'?MaskModel:require('./mask.js');
 const E=typeof module==='undefined'?EditModel:require('./edit-model.js');
 function range(c,a,origin,seconds=0,existing){
  if(a.kind==='image')return {w:a.width,h:a.height,fps:30,nativeFrames:1,first:0,last:0,origin:0,still:true};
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
 function compareMasks(track,left,right){
  const runs=alpha=>VM.visibleRuns({w:track.w,h:track.h,alpha});
  const x=runs(left),y=runs(right);
  const area=r=>r.reduce((n,value,i)=>i%2?n+value:n,0);
  let overlap=0;
  for(let i=0,j=0;i<x.length&&j<y.length;){
   const r=x[i]+x[i+1],s=y[j]+y[j+1];
   overlap+=Math.max(0,Math.min(r,s)-Math.max(x[i],y[j]));
   if(r<=s)i+=2;
   if(s<=r)j+=2
  }
  return {overlap,left:area(x),right:area(y)}
 }
 function agreement(track,a,b){
  const {overlap,left,right}=compareMasks(track,a[3],b[3]);
  return overlap/Math.max(1,left+right-overlap)
 }
 function alignLayers(track,details,count){
  // A second drag can change the order in which two objects are found.
  // Pair identities by their masks at common native frames. Never attach a
  // new object to a hidden layer or a manually created one by ordinal alone.
  const old=track.refine;
  if(!old||count<2||old.visible.length<2)return count;
  const pairs=[],lookup=[0],taken=new Set([0]);
  const code=p=>p?.base||p?.auto;
  for(let i=1;i<count;i++){
   const candidates=[];
   for(const f of details.values()){
    const now=code(f.layers[i]);
    if(!now)continue;
    const previous=R.frame(old,f.n);
    if(previous)candidates.push([now,previous])
   }
   for(let j=1;j<old.visible.length;j++){
    const shared=candidates.filter(([,f])=>code(f.layers[j]));
    let score=0,probes=0;
    for(let k=0;k<shared.length;k+=Math.ceil(shared.length/12)){
     const [a,f]=shared[k],b=code(f.layers[j]);
     const {overlap,left,right}=compareMasks(track,a,b);
     score+=2*overlap/Math.max(1,left+right);probes++
    }
    if(probes&&score/probes>=.42)pairs.push({i,j,score:score/probes+.01*Math.min(probes,5)})
   }
  }
  for(const {i,j} of pairs.sort((a,b)=>b.score-a.score)){
   if(lookup[i]||taken.has(j))continue;
   lookup[i]=j;taken.add(j)
  }
  let total=old.visible.length;
  for(let i=1;i<count;i++)if(!lookup[i])lookup[i]=total++;
  if(total>9)throw Error('补框后附属物超过 8 层，请先重置不需要的手工物件');
  if(lookup.every((v,i)=>v===i))return total;
  for(const [n,f] of details){
   let next={...f,layers:[f.layers[0]]};
   for(let i=1;i<f.layers.length;i++)next=R.put(next,lookup[i],f.layers[i]);
   details.set(n,next)
  }
  return total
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
  const records=new Map(),inclusive=new Map(),details=new Map();
  let total=0,extra=0,layerCount=1;
  function add(row,alternate,detail){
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
   if(detail!==undefined){
    if(!VM.validDetail(detail,w,h))throw Error('精修分层数据无效');
    const [n,state,score]=row;
    for(const l of detail.layers)for(const code of Object.values(l))extra+=code.length;
    for(const code of detail.tint||[])extra+=code.length;
    if(extra>256*1024**2)throw Error('精修轮廓数据过大，请缩短范围');
    layerCount=Math.max(layerCount,detail.layers.length);
    details.set(n,{n,state,score,...detail})
   }
   records.set(row[0],row)
  }
  function finish(withItems=false){
   if(records.size!==last-first+1)throw Error('尚有源帧未完成分析');
   const fresh=new Set();
   const result=VM.replace(track,[...records.values()].map(s=>{
    const row=withItems?inclusive.get(s[0])||s:s;
    const chosen=existing?revise(track,row):row;
    if(chosen===row)fresh.add(row[0]);
    return chosen
   }));
   if(details.size){
    if(details.size!==records.size)throw Error('精修数据缺帧');
    const previous=track.refine,aligned=new Map(details);
    const count=alignLayers(track,aligned,layerCount);
    const visible=Array.from({length:Math.max(count,previous?.visible.length||0)},(_,i)=>previous?.visible[i]??true);
    const r={...previous,v:previous?.v||1,enabled:previous?.enabled??true,strength:previous?.strength??100,visible};
    r.frames=result.samples.map(s=>{
     const [n,state,score]=s,before=previous&&R.frame(previous,n);
     if(!fresh.has(n)){
      if(!before)return VM.plainFrame(s);
      if(VM.at(track,n)?.[3]===s[3])return state==='review'&&before.state!==state?{...before,state,score}:before;
      return VM.plainFrame(s)
     }
     // Continuing from a rendered frame must not bake the user's edits
     // into the new base or discard a previously separated item.
     if(config.alpha&&n===origin&&before)return R.preserveOrigin(aligned.get(n),before);
     return R.rebase(aligned.get(n),before)
    });
    if(r.frames.some(f=>f.layers[0].scene!==undefined)){
     r.v=2;r.foreground??=[]
    }
    result.refine=r;
    if(previous){
     const custom=!r.enabled||r.strength!==100||r.visible.includes(false);
     result.samples=result.samples.map((s,i)=>{
      const f=r.frames[i];
      return fresh.has(s[0])&&(custom||f.layers.some(l=>l.mask)||config.alpha&&s[0]===origin)?
       R.output(result,r,f):s
     })
    }
   }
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
