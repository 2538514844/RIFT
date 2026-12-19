// Source coordinates are measured in 1/30 s. Each segment has two output
// boundaries, so adjacent edits can cut directly between unrelated timestamps.
const TimeMap=(()=>{
 const curve=typeof module!=='undefined'?require('./curves.js'):Curves;
 const modes=['linear','in','out','smooth','bezier'];
 const frozen=c=>c.time?.freeze!==undefined;
 const segment=(a,b,x,y,mode='linear')=>[[a,x,{mode}],[b,y]];
 const spans=c=>c.time?.spans||[segment(0,c.d,c.sourceIn||0,(c.sourceIn||0)+c.d)];
 const ratio=asset=>(asset.fps||30)/30;
 const count=asset=>asset.nativeFrames||asset.frames*ratio(asset);
 function valid(c,asset,overlay){
  const m=c.time;
  if(!m||m.v!==1||asset?.kind!=='video'||!Number.isInteger(c.sourceIn)||c.sourceIn<0||c.sourceIn>=asset.frames)return false;
  if(frozen(c))return overlay&&Number.isFinite(m.freeze)&&m.freeze>=0&&m.freeze*ratio(asset)<count(asset)&&
   !c.gain&&Object.keys(m).every(k=>k==='v'||k==='freeze');
  if(!Array.isArray(m.spans)||!m.spans.length||m.spans.length>512||Object.keys(m).some(k=>k!=='v'&&k!=='spans'))return false;
  let t=0;
  for(const s of m.spans){
   if(!Array.isArray(s)||s.length!==2||!s.every(p=>Array.isArray(p)&&Number.isInteger(p[0])&&
    Number.isFinite(p[1])&&p[1]>=0&&p[1]<=asset.frames&&curve.valid(p,18000)))return false;
   if(s[0][0]!==t||s[1][0]<=t||!modes.includes(s[0][2]?.mode||'linear'))return false;
   if(s[0][2]?.mode==='bezier'){
    const [a,b]=s,left=Math.min(a[1],b[1])-1e-6,right=Math.max(a[1],b[1])+1e-6;
    if([a[1]+(a[2].out?.[1]||0),b[1]+(b[2]?.in?.[1]||0)].some(v=>v<left||v>right))return false
   }
   t=s[1][0]
  }
  return t===c.d
 }
 function bounds(c,local){
  if(!c.time)return [(c.sourceIn||0)+local,(c.sourceIn||0)+local+1];
  if(frozen(c))return [c.time.freeze,c.time.freeze];
  const list=c.time.spans;
  let i=0,j=list.length-1;
  while(i<j){const m=(i+j)>>1;if(list[m][1][0]<=local)i=m+1;else j=m}
  const s=list[i],get=f=>curve.sample(s,f,'linear',0,0,18000);
  return [get(local),get(local+1)]
 }
 function frame(c,local,asset){
  const [a,b]=bounds(c,local),x=a*ratio(asset);
  // A backwards interval starts immediately before its exclusive high edge.
  const n=b<a?Math.ceil(x-1e-8)-1:Math.floor(x+1e-8);
  return Math.max(0,Math.min(count(asset)-1,n))
 }
 function portion(c,start,end,origin=0){
  const result=[];
  for(const s of spans(c)){
   const a=Math.max(start,s[0][0]),b=Math.min(end,s[1][0]);
   if(a>=b)continue;
   const pair=curve.slice(s,a,b-a+1,'linear',0,0,18000);
   for(const p of pair)p[0]+=a-origin;
   result.push(pair)
  }
  return result
 }
 function trim(c,start,d){
  if(frozen(c))return {...c.time};
  const list=portion(c,start,start+d,start);
  if(!list.length)return null;
  if(start<0){
   const x=list[0][0][1];list.unshift(segment(0,-start,x+start,x))
  }
  if(start+d>c.d){
   const x=list.at(-1)[1][1];list.push(segment(c.d-start,d,x,x+start+d-c.d))
  }
  return {v:1,spans:list}
 }
 function replace(c,start,end,x,y,mode='linear'){
  return {v:1,spans:[...portion(c,0,start),segment(start,end,x,y,mode),...portion(c,end,c.d)]}
 }
 function split(c,at){
  return {v:1,spans:[...portion(c,0,at),...portion(c,at,c.d)]}
 }
 function offset(c,left,d){
  return c.time?{time:trim(c,left,d)}:{sourceIn:c.sourceIn+left}
 }
 return {bounds,frame,valid,segment,spans,modes,replace,split,trim,offset,frozen,ratio,count}
})();
if(typeof module!=='undefined')module.exports=TimeMap;
