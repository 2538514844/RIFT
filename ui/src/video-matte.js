// Editable contours are indexed by native frame. Unlike a pose, a missing
// foreground cannot be interpolated across an occlusion.
const VideoMatte=(()=>{
 const states=['anchor','auto','review','lost','found','hidden'];
 const manual=s=>s?.[1]==='anchor'||s?.[1]==='hidden';
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
 const values=new Int8Array(128).fill(-1);
 for(let i=0;i<64;i++)values[alphabet.charCodeAt(i)]=i;
 // Unsigned delta/run pairs. A short gap or run uses one JSON-safe character.
 function pack(runs){
  let out='',end=0;
  function put(n){
   while(n>=32){out+=alphabet[32+(n&31)];n>>>=5}
   out+=alphabet[n]
  }
  for(let i=0;i<runs.length;i+=2){
   put(runs[i]-end);put(runs[i+1]);end=runs[i]+runs[i+1]
  }
  return out
 }
 function decode(text,limit,runs){
  let end=0,p=0;
  function get(){
   let n=0;
   for(let j=0;j<=20;j+=5){
    const c=values[text.charCodeAt(p++)];
    if(!(c>=0))return -1;
    n+=(c&31)<<j;
    if(c<32)return j&&c===0?-1:n
   }
   return -1
  }
  let count=0;
  while(p<text.length){
   const gap=get(),length=get();
   if(gap<0||length<1||++count>131072)return false;
   end+=gap+length;
   if(end>limit)return false;
   if(runs)runs.push(end-length,length)
  }
  return true
 }
 // v3 keeps 8-bit source alpha. Each pair of unsigned LEB128 values is
 // [transparent gap, 2 * length + literal]. Even blocks are solid white.
 // Odd blocks carry one byte per edge pixel. Empty frames stay empty.
 const isTrack=t=>t?.v===2||t?.v===3;
 const alphaSize=(w,h)=>[w,h].every(n=>Number.isInteger(n)&&n>=1&&n<=8192)&&w*h<=16777216;
 const bytes=s=>Uint8Array.fromBase64?Uint8Array.fromBase64(s,{lastChunkHandling:'strict'}):Uint8Array.from(atob(s),c=>c.charCodeAt(0));
 function encode(a){
  if(a.toBase64)return a.toBase64();
  let text='';
  for(let i=0;i<a.length;i+=16384)text+=String.fromCharCode(...a.subarray(i,i+16384));
  return btoa(text)
 }
 function packAlpha(alpha){
  const data=[];
  const put=n=>{while(n>=128){data.push(128+(n&127));n>>>=7}data.push(n)};
  for(let i=0;i<alpha.length;){
   const last=i;
   while(i<alpha.length&&!alpha[i])i++;
   if(i===alpha.length)break;
   const a=i,edge=alpha[i]!==255;
   while(i<alpha.length&&alpha[i]&&(alpha[i]!==255)===edge)i++;
   put(a-last);put((i-a)*2+Number(edge));
   if(edge)for(let k=a;k<i;k++)data.push(alpha[k])
  }
  return encode(Uint8Array.from(data))
 }
 function walk(code,limit,visit){
  if(typeof code!=='string'||code.length%4||code.length>Math.min(48*1024**2,4*limit+16)||
     !/^[A-Za-z0-9+/]*={0,2}$/.test(code))return false;
  let data;
  try{data=bytes(code)}catch{return false}
  if(code.endsWith('=')&&encode(data.subarray(data.length-data.length%3))!==code.slice(-4))return false;
  let at=0,end=0,prior=-1;
  function get(){
   let n=0;
   for(let j=0;j<=21&&at<data.length;j+=7){
    const b=data[at++];
    n+=(b&127)<<j;
    if(b<128)return j&&!b?-1:n
   }
   return -1
  }
  while(at<data.length){
   const gap=get(),block=get(),length=block>>>1,edge=block&1;
   if(gap<0||block<2||!gap&&edge===prior)return false;
   const start=end+gap;
   end=start+length;
   if(end>limit)return false;
   if(edge){
    if(at+length>data.length)return false;
    for(let i=at;i<at+length;i++)if(!data[i]||data[i]===255)return false
   }
   if(visit)visit(start,end,edge?data:null,at);
   if(edge)at+=length;
   prior=edge
  }
  return true
 }
 function validAlpha(r){
  return !!r&&alphaSize(r.w,r.h)&&Object.keys(r).every(k=>['w','h','alpha'].includes(k))&&walk(r.alpha,r.w*r.h)
 }
 function alphaInto(r,dest,stride=1,channel=0){
  if(!alphaSize(r.w,r.h)||dest.length<stride*r.w*r.h||!walk(r.alpha,r.w*r.h,(a,b,values,offset)=>{
   if(!values&&stride===1)dest.fill(255,a,b);
   else for(let i=a;i<b;i++)dest[stride*i+channel]=values?values[offset+i-a]:255
  }))throw Error('原片透明度数据损坏');
  return dest
 }
 function visibleRuns(r){
  if(r.runs)return r.runs;
  const runs=[];
  walk(r.alpha,r.w*r.h,(a,b,values,offset)=>{
   if(!values){runs.push(a,b-a);return}
   for(let i=a;i<b;){
    if(values[offset+i-a]<128){i++;continue}
    const start=i++;
    while(i<b&&values[offset+i-a]>=128)i++;
    runs.push(start,i-start)
   }
  });
  return runs
 }
 // v3 keeps its render-ready samples. The optional refinement recipe is
 // lossless and portable, so reopening never needs the original AI models.
 const record=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k));
 const shiftKeys=['shiftR','shiftG','shiftB'];
 function validDetail(d,w,h,count=9,check=code=>walk(code,w*h),paint=false){
  if(!record(d,['layers','tint'])||!Array.isArray(d.layers)||!d.layers.length||d.layers.length>count)return false;
  for(const [index,layer] of d.layers.entries()){
   if(!record(layer,['base','scene','auto','mask','value','guard','excluded','originalRGB',...(paint?shiftKeys:[])])||typeof layer.base!=='string'||
      'scene' in layer&&(index!==0||!('auto' in layer)||layer.scene===layer.base)||
      shiftKeys.some(k=>k in layer)&&(!layer.mask||!shiftKeys.every(k=>k in layer)||!shiftKeys.some(k=>layer[k]))||
      'excluded' in layer&&(index!==0||!layer.excluded)||
      'originalRGB' in layer&&(!layer.mask||!layer.originalRGB)||
      ('mask' in layer)!==('value' in layer)||('mask' in layer&&!layer.mask)||
      !Object.values(layer).every(check))return false
  }
  return !('tint' in d)||Array.isArray(d.tint)&&d.tint.length===3&&d.tint.every(check)
 }
 function plainFrame([n,state,score,base]){
  return {n,state,score,layers:[{base}]}
 }
 function validRefinement(t){
  const r=t.refine;
  if(t.v!==3||!record(r,['v','enabled','strength','visible','frames','palette',...(r?.v===2?['foreground']:[])])||![1,2].includes(r.v)||
     r.v===2&&!Array.isArray(r.foreground)||typeof r.enabled!=='boolean'||!Number.isInteger(r.strength)||r.strength<0||r.strength>100||
    !Array.isArray(r.visible)||!r.visible.length||r.visible.length>9||!r.visible.every(x=>typeof x==='boolean')||
    !Array.isArray(r.frames)||r.frames.length!==t.samples.length)return false;
  for(const key of ['palette','foreground'])if(key in r&&(!Array.isArray(r[key])||r[key].length>16||r[key].some(c=>
    !Array.isArray(c)||c.length!==3||c.some(n=>!Number.isInteger(n)||n<0||n>255))))return false;
  let total=0;
  function check(code){
   return typeof code==='string'&&(total+=code.length)<=256*1024**2&&walk(code,t.w*t.h)
  }
  return r.frames.every((f,i)=>{
   if(!record(f,['n','state','score','layers','tint','mute'])||
     'mute' in f&&(f.mute!==true||t.samples[i][1]!=='hidden'))return false;
   const {n,state,score,mute,...detail}=f;
   return n===t.samples[i][0]&&states.includes(state)&&Number.isInteger(score)&&score>=0&&score<=100&&
     validDetail(detail,t.w,t.h,r.visible.length,check,r.v===2)&&(r.v===2||!('scene' in f.layers[0]))&&
    ((state==='lost'||state==='hidden')===!f.layers.some(l=>l.base))
  })
 }
 function valid(track){
  if(!isTrack(track)||Object.keys(track).some(k=>!['v','w','h','samples','refine'].includes(k)))return false;
  const {w,h,samples}=track;
  const high=track.v===3;
  if(high?!alphaSize(w,h):![w,h].every(n=>Number.isInteger(n)&&n>=16&&n<=1024))return false;
  if(!Array.isArray(samples)||!samples.length||samples.length>36000)return false;
  let total=0,last=-1;
  for(const sample of samples){
   if(!Array.isArray(sample)||sample.length!==4)return false;
   const [n,state,score,code]=sample;
   if(!Number.isInteger(n)||n<=last||n>=36000||!states.includes(state)||
    !Number.isInteger(score)||score<0||score>100||typeof code!=='string'||
    (state==='lost'||state==='hidden')!==(code==='')||
    (total+=code.length)>(high?128*1024**2:35000000)||!(high?walk(code,w*h):decode(code,w*h)))return false;
   last=n
  }
  return !('refine' in track)||validRefinement(track)
 }
 function at(track,n){
  const list=track.samples;
  let l=0,r=list.length;
  while(l<r){
   const j=(l+r)>>1;
   if(list[j][0]<n)l=j+1;else r=j
  }
  if(list[l]?.[0]===n)return list[l];
  if(track.v===3)return;
  // A rate change can expose an unsampled native frame between two
  // project frames. Never bridge a cut, an explicit gap or a missing mask.
  if(!l||l===list.length)return;
  const a=list[l-1],b=list[l];
  if(b[0]-a[0]>6||!a[3]||!b[3])return;
  return n-a[0]<=b[0]-n?a:b
 }
 function region(track,n){
  const {w,h}=track,runs=[];
  const code=at(track,n)?.[3];
  if(track.v===3)return {w,h,alpha:code||''};
  if(code&&!decode(code,w*h,runs))throw Error('逐帧轮廓数据不完整');
  return {w,h,runs}
 }
 function replace(track,samples){
  const out=new Map(track.samples.map(s=>[s[0],s]));
  for(const s of samples)out.set(s[0],s);
  const next={...track,samples:[...out.values()].sort((a,b)=>a[0]-b[0])};
  if(track.refine){
   const old=new Map(track.refine.frames.map((f,i)=>[f.n,[track.samples[i],f]]));
   next.refine={...track.refine,frames:next.samples.map(s=>{
    const pair=old.get(s[0]);
    return pair&&pair[0][3]===s[3]&&pair[0][1]===s[1]?pair[1]:plainFrame(s)
   })}
  }
  return next
 }
 function interval(track,origin,frames){
  // Corrections partition the native timeline. A rerun stops before the
  // next explicit anchor in each direction, even on a reversed clip.
  let lo=-1,hi=36000;
  for(const s of track.samples)if(manual(s)){
   if(s[0]<origin)lo=s[0];
   if(s[0]>origin){hi=s[0];break}
  }
  const ids=[...new Set(frames)].filter(n=>n>lo&&n<hi).sort((a,b)=>a-b);
  return [ids.filter(n=>n>origin),ids.filter(n=>n<origin).reverse()]
 }
 return {valid,at,region,pack,interval,replace,manual,isTrack,packAlpha,alphaInto,validAlpha,visibleRuns,bytes,encode,
  plainFrame,validDetail,walk}
})();
if(typeof module!=='undefined')module.exports=VideoMatte;
