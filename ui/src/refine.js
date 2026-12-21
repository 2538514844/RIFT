// Non-destructive alpha layers. Rendering uses the committed v3 samples.
// The recipe is evaluated only in the editor and its background worker.
const MatteRecipe=(()=>{
 const VM=typeof module==='undefined'?VideoMatte:require('./video-matte.js');
 function start(track){
  if(track.v!==3)throw Error('精修需要原片轮廓');
  return track.refine||{v:1,enabled:true,strength:100,visible:[true],frames:track.samples.map(VM.plainFrame)}
 }
 function frame(r,n){
  let lo=0,hi=r.frames.length;
  while(lo<hi){
   const i=(lo+hi)>>1;
   if(r.frames[i].n<n)lo=i+1;else hi=i
  }
  if(r.frames[lo]?.n===n)return r.frames[lo]
 }
 const layer=(f,index)=>f.layers[index]||{base:''};
 const shiftKeys=['shiftR','shiftG','shiftB'];
 const shifts=p=>p.shiftR===undefined?null:shiftKeys.map(k=>p[k]);
 function change(r,edits){
  const frames=r.frames.map(f=>edits.get(f.n)||f);
  const v=r.v===2||[...edits.values()].some(f=>f.layers.some(p=>shifts(p)||p.scene!==undefined))?2:1;
  return {...r,v,frames,...(v===2?{foreground:r.foreground||[]}:{})}
 }
 function put(f,index,part){
  const layers=f.layers.slice();
  while(layers.length<=index)layers.push({base:''});
  layers[index]=part;
  return {...f,layers}
 }
 function clear(f){
  const {mute,...original}=f;
  const layers=f.layers.map(({base,scene,auto,excluded})=>({base,...(scene===undefined?{}:{scene}),
   ...(auto===undefined?{}:{auto}),...(excluded?{excluded}:{})}));
  while(layers.length>1&&!layers.at(-1).base&&!layers.at(-1).auto)layers.pop();
  return {...original,layers}
 }
 function unmute(f){
  const {mute,...saved}=f;
  return saved
 }
 function reset(r,n){
  if(n!==undefined){
   const f=frame(r,n);
   return f?change(r,new Map([[n,clear(f)]])):r
  }
  const frames=r.frames.map(clear),count=frames.reduce((n,f)=>Math.max(n,f.layers.length),1);
  const {palette,foreground,...original}=r;
  const hasScene=frames.some(f=>f.layers[0].scene!==undefined);
  return {...original,...(hasScene?{v:2,foreground:[]}:{v:1}),enabled:true,strength:100,visible:Array(count).fill(true),frames}
 }
 function decode(t,code){
  return VM.alphaInto({w:t.w,h:t.h,alpha:code||''},new Uint8Array(t.w*t.h))
 }
 function resolve(t,r,p,before=false){
  const mix=before||!r.enabled?0:r.strength;
  const raw=decode(t,mix===100&&p.auto!==undefined?p.auto:p.base);
  if(mix>0&&mix<100&&p.auto!==undefined){
   const auto=decode(t,p.auto);
   for(let i=0;i<raw.length;i++)raw[i]=Math.round(raw[i]+(auto[i]-raw[i])*mix/100)
  }
  if(!before&&p.mask){
   const painted=decode(t,p.value);
   VM.walk(p.mask,raw.length,(a,b)=>raw.set(painted.subarray(a,b),a))
  }
  return raw
 }
 function merged(t,r,f,before=false,solo=-1){
  if(!f||f.mute&&!before)return new Uint8Array(t.w*t.h);
  let result;
  for(let i=0;i<f.layers.length;i++){
   if(solo>=0?i!==solo:!r.visible[i])continue;
   const a=resolve(t,r,f.layers[i],before);
   if(!result)result=a;
   else for(let j=0;j<a.length;j++)if(a[j]>result[j])result[j]=a[j]
  }
  return result||new Uint8Array(t.w*t.h)
 }
 function output(t,r,f){
  if(f.mute)return [f.n,'hidden',0,''];
  const chosen=f.layers.filter((p,i)=>r.visible[i]&&(p.base||p.auto||p.mask));
  const strength=r.enabled?r.strength:0;
  let code='';
  if(chosen.length===1&&!chosen[0].mask&&(strength===0||strength===100||chosen[0].auto===undefined)){
   const p=chosen[0];code=strength===0?p.base:p.auto??p.base
  }else if(chosen.length)code=VM.packAlpha(merged(t,r,f));
  const manual=f.layers.some((p,i)=>r.visible[i]&&p.guard);
  if(!code)return [f.n,manual||['anchor','hidden'].includes(f.state)?'hidden':'lost',0,''];
  if(manual||f.state==='anchor'||f.state==='hidden')return [f.n,'anchor',100,code];
  return [f.n,f.state==='lost'?'review':f.state,f.score,code]
 }
 function freeze(t,r){
  const track={...t,refine:r,samples:r.frames.map(f=>output(t,r,f))};
  if(!VM.valid(track))throw Error('精修结果无效或容量超限，已保留原工程');
  return track
 }
 // Patches are sparse native-size mattes, including erasures (mask=255,
 // value=0). Propagation can never overwrite confirmed pixels.
 function apply(t,f,index,patch,manual=true){
  const p=layer(f,index),guard=decode(t,p.guard);
  const mask=decode(t,p.mask),value=decode(t,p.value),src=decode(t,patch.value);
  const action=patch.action||'paint';
  const color=(p.originalRGB||patch.originalRGB)&&decode(t,p.originalRGB);
  const sampled=typeof patch.originalRGB==='string'&&decode(t,patch.originalRGB);
  const rgb=(patch.tint||shifts(p))&&shiftKeys.map(k=>decode(t,p[k]));
  const incoming=patch.tint?.map(code=>decode(t,code));
  let changed=false;
  const valid=VM.walk(patch.mask,mask.length,(a,b)=>{
   for(let i=a;i<b;i++){
    if(!manual&&guard[i])continue;
    if(action==='release'){guard[i]=0}
    else{
     if(action==='reset'){mask[i]=0;value[i]=0;guard[i]=0;if(color)color[i]=0;if(rgb)for(const ch of rgb)ch[i]=0}
     else{
      mask[i]=255;value[i]=src[i];if(manual)guard[i]=255;
      const restore=sampled?sampled[i]:patch.originalRGB;
      if(rgb&&(!src[i]||restore||incoming)){
       for(let c=0;c<3;c++)rgb[c][i]=src[i]&&!restore&&incoming?incoming[c][i]:0
      }
      if(color){
       if(!src[i]||incoming)color[i]=0;
       if(src[i]&&restore)color[i]=255
      }
     }
    }
    changed=true
   }
  });
  if(!valid)throw Error('局部修正数据无效');
  if(!changed)return f;
  const next={...p},code=VM.packAlpha(mask),confirmed=VM.packAlpha(guard);
  if(code){next.mask=code;next.value=VM.packAlpha(value)}
  else{delete next.mask;delete next.value}
  if(confirmed)next.guard=confirmed;else delete next.guard;
  if(rgb){
   const codes=rgb.map(ch=>VM.packAlpha(ch));
   if(code&&codes.some(Boolean))shiftKeys.forEach((key,i)=>next[key]=codes[i]);
   else for(const key of shiftKeys)delete next[key]
  }
  if(color){
   const rgb=VM.packAlpha(color);
   if(rgb)next.originalRGB=rgb;else delete next.originalRGB
  }
  return put(f,index,next)
 }
 function patchFrom(t,mask,values){
  const value=new Uint8Array(t.w*t.h);
  for(let i=0;i<mask.length;i++)if(mask[i])value[i]=values[i];
  return {mask:VM.packAlpha(mask),value:VM.packAlpha(value)}
 }
 // Separate confirmed alpha-only strokes from those restoring original
 // colors. Motion is checked independently for spatially distinct edits.
 function confirmations(t,r,p){
  const mask=decode(t,p.guard),values=resolve(t,r,p);
  const normal=()=>({...patchFrom(t,mask,values),...(shifts(p)?{tint:shifts(p)}:{})});
  if(!p.originalRGB)return [normal()];
  const color=decode(t,p.originalRGB);
  for(let k=0;k<mask.length;k++){
   if(!mask[k])color[k]=0;
   else if(color[k])mask[k]=0
  }
  const result=[];
  if(mask.some(Boolean))result.push(normal());
  if(color.some(Boolean))result.push({...patchFrom(t,color,values),originalRGB:true});
  return result
 }
 function rebase(f,previous){
  if(!previous)return f;
  let out=f;
  for(let i=0;i<previous.layers.length;i++){
   const {mask,value,guard,originalRGB,shiftR,shiftG,shiftB}=previous.layers[i];
   if(mask)out=put(out,i,{...layer(out,i),mask,value,...(guard?{guard}:{}),...(originalRGB?{originalRGB}:{}),
    ...(shiftR!==undefined?{shiftR,shiftG,shiftB}:{})})
  }
  return out
 }
 // The legacy pen acts on the composite. Preserve which layer owns each
 // touched pixel, including when the body is hidden. A whole-frame mute
 // must survive changing strength, visibility, or recomputing the edges.
 function correct(t,r,f,code){
  if(code===null)return {...f,mute:true};
  const next=decode(t,code),current=merged(t,r,f);
  const owner=new Uint8Array(current.length),first=r.visible.indexOf(true);
  if(first<0)throw Error('请先启用至少一个图层');
  owner.fill(first);
  const changed=new Uint8Array(current.length);
  for(let k=0;k<next.length;k++)if(current[k]!==next[k]||f.mute)changed[k]=255;
  if(!changed.some(Boolean))return f;
  const saved=unmute(f);
  for(let i=saved.layers.length-1;i>=0;i--)if(r.visible[i]){
   const a=resolve(t,r,saved.layers[i]);
   for(let k=0;k<a.length;k++)if(changed[k]&&a[k]&&a[k]===current[k])owner[k]=i
  }
  let out=saved;
  for(let i=0;i<r.visible.length;i++)if(r.visible[i]){
   const prev=resolve(t,r,layer(saved,i));
   const select=new Uint8Array(current.length),value=new Uint8Array(current.length);
   for(let k=0;k<prev.length;k++)if(changed[k]&&(prev[k]||owner[k]===i&&next[k])){
    select[k]=255;
    if(owner[k]===i)value[k]=next[k]
   }
   if(select.some(Boolean))out=apply(t,out,i,{mask:VM.packAlpha(select),value:VM.packAlpha(value)})
  }
  return out
 }
 function preserveOrigin(f,previous){
  // A rendered matte can be a tracking anchor even when the image
  // originally had no visible prediction. Keep the original state if
  // the only visible pixels came from a replacement brush.
  if(!previous)return f;
  return previous.layers.some(l=>l.base)?{...previous,state:'anchor',score:100}:previous
 }
 // Split off pixels already selected on the body. Overlap must disappear
 // on both sides of an edit, so hiding the item really hides those pixels.
 function transfer(t,r,f,index,patch,manual=true){
  if(index<1)throw Error('请先选择或新建一个附属物');
  const mask=decode(t,patch.mask),body=resolve(t,r,layer(f,0)),item=resolve(t,r,layer(f,index));
  const bodyLock=!manual&&decode(t,layer(f,0).guard),itemLock=!manual&&decode(t,layer(f,index).guard);
  for(let i=0;i<mask.length;i++)if(mask[i]){
   if(!body[i]||!manual&&(bodyLock[i]||itemLock[i]))mask[i]=0;
   else item[i]=Math.max(body[i],item[i])
  }
  const selection=VM.packAlpha(mask);
  if(!selection)return f;
  const next=apply(t,f,0,{mask:selection,value:''},manual);
  return apply(t,next,index,{...patchFrom(t,mask,item),originalRGB:layer(f,0).originalRGB,tint:shifts(layer(f,0))},manual)
 }
 function batches(r,halo=1){
  const rows=r.frames.map(f=>[f.n,...f.layers.map(l=>l.scene??l.base)]);
  const result=[];
  for(let start=0;start<rows.length;){
   let size=0,end=start;
   const first=Math.max(0,start-halo);
   for(let i=first;i<rows.length&&i<first+512;i++){
    const bytes=rows[i].reduce((s,c)=>s+(typeof c==='string'?c.length:0),64);
    if(size+bytes>34*1024**2)break;
    size+=bytes;end=i+1
   }
   const after=end===rows.length?end:end-halo;
   if(after<=start)throw Error('原片蒙版过大，请缩短范围');
   result.push({start,after,rows:rows.slice(first,end)});
   start=after
  }
  return result
 }
 function tintBounds(channels,w,h){
  if(!channels)return;
  let l=w,t=h,r=0,d=0;
  for(const code of channels)VM.walk(code,w*h,(a,b)=>{
   const y=Math.floor(a/w),z=Math.floor((b-1)/w);
   t=Math.min(t,y);d=Math.max(d,z+1);
   l=Math.min(l,y===z?a%w:0);r=Math.max(r,y===z?(b-1)%w+1:w)
  });
  if(r>l)return {x:l,y:t,width:r-l,height:d-t,w,h}
 }
 function colorLocks(r,f,solo=-1){
  return f.layers.filter((l,i)=>l.originalRGB&&(solo<0?r.visible[i]:solo===i)).map(l=>l.originalRGB)
 }
 // Manual RGB is relative to the source, independently of automatic
 // strength, and must replace any automatic decontamination at this pixel.
 function colorPlan(r,f,w,h,solo=-1){
  if(!f||f.mute)return;
  const manual=[],locks=colorLocks(r,f,solo);
  for(let i=f.layers.length-1;i>=0;i--){
   const channels=shifts(f.layers[i]);
   if(!channels||!(solo<0?r.visible[i]:solo===i))continue;
   manual.push({channels,strength:100,locks:locks.slice()});
   locks.push(...channels.filter(Boolean))
  }
  if(r.enabled&&f.tint&&r.strength)manual.push({channels:f.tint,strength:r.strength,locks});
  if(!manual.length)return;
  const roi=tintBounds(manual.flatMap(p=>p.channels),w,h);
  if(roi)return {roi,apply(data){
   for(const p of manual)tintPixels(data,p.channels,p.strength,roi,p.locks);
   return data
  }}
 }
 function tintPixels(data,channels,strength,roi,locks=[]){
  if(!channels||!strength)return data;
  const limit=roi?roi.w*roi.h:data.length/4;
  const protectedRGB=locks.length?new Uint8Array(limit):null;
  for(const lock of locks)VM.walk(lock,limit,(a,b)=>protectedRGB.fill(1,a,b));
  for(let c=0;c<3;c++)VM.walk(channels[c],limit,(a,b,v,off)=>{
   for(let i=a;i<b;i++){
    if(protectedRGB?.[i])continue;
    const delta=(v?v[off+i-a]:255)-128;
    const p=roi?(Math.floor(i/roi.w)-roi.y)*roi.width+(i%roi.w-roi.x):i;
    data[4*p+c]+=Math.round(delta*strength/100)
   }
  });
  return data
 }
 function session(track){
  let r=start(track),past=[],future=[];
  function save(next){
   if(next===r)return false;
   past.push(r);if(past.length>64)past.shift();
   future=[];r=next;return true
  }
  function step(undo=true){
   const from=undo?past:future,to=undo?future:past;
   if(!from.length)return false;
   to.push(r);r=from.pop();return true
  }
  return {get recipe(){return r},get undo(){return !!past.length},get redo(){return !!future.length},save,step}
 }
 return {start,frame,layer,change,put,clear,reset,decode,resolve,merged,output,freeze,apply,patchFrom,confirmations,tintBounds,tintPixels,colorLocks,colorPlan,session,rebase,transfer,batches,preserveOrigin,correct,unmute}
})();
if(typeof module!=='undefined')module.exports=MatteRecipe;
