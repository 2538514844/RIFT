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
 function valid(track){
  if(track?.v!==2||Object.keys(track).some(k=>!['v','w','h','samples'].includes(k)))return false;
  const {w,h,samples}=track;
  if(![w,h].every(n=>Number.isInteger(n)&&n>=16&&n<=1024)||!Array.isArray(samples)||!samples.length||samples.length>36000)return false;
  let total=0,last=-1;
  for(const sample of samples){
   if(!Array.isArray(sample)||sample.length!==4)return false;
   const [n,state,score,code]=sample;
   if(!Number.isInteger(n)||n<=last||n>=36000||!states.includes(state)||
    !Number.isInteger(score)||score<0||score>100||typeof code!=='string'||
    (state==='lost'||state==='hidden')!==(code==='')||
    (total+=code.length)>35000000||!decode(code,w*h))return false;
   last=n
  }
  return true
 }
 function at(track,n){
  const list=track.samples;
  let l=0,r=list.length;
  while(l<r){
   const j=(l+r)>>1;
   if(list[j][0]<n)l=j+1;else r=j
  }
  if(list[l]?.[0]===n)return list[l];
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
  if(code&&!decode(code,w*h,runs))throw Error('逐帧轮廓数据不完整');
  return {w,h,runs}
 }
 function replace(track,samples){
  const out=new Map(track.samples.map(s=>[s[0],s]));
  for(const s of samples)out.set(s[0],s);
  return {...track,samples:[...out.values()].sort((a,b)=>a[0]-b[0])}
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
 return {valid,at,region,pack,interval,replace,manual}
})();
if(typeof module!=='undefined')module.exports=VideoMatte;
