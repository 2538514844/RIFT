// Mix only the requested project range. The same 48 kHz samples feed playback and export.
const Mixer=(()=>{
 const T=typeof module!=='undefined'?require('./tracks.js'):Tracks;
 const rate=48000, perFrame=1600;
 const gainOf=clip=>clip.gain??(T.isOverlay(clip.lane)?0:100);
 function plan(doc,assets){
  const practice=doc.practice!==false,parts=[];
  const add=(c,start)=>{
   const audio=assets[c.asset]?.audio,gain=gainOf(c)/100;
   if(!audio||!gain||doc.hide[c.lane||'v'])return;
   parts.push({audio,start,d:c.d,offset:c.sourceIn||0,gain})
  };
  let t=0;
  for(const c of doc.clips){add(c,t);t+=c.d}
  for(const p of T.items(doc,false))if(T.isMedia(p.lane))add(p.source,p.start);
  const channels=parts.some(p=>p.audio.pcm.length>1)?2:1;
  return {practice,start:T.audioStart(doc),parts,channels,hasAudio:practice||parts.length>0}
 }
 function samples(mix,frame,count,volume=1,limit=true){
  const size=count*perFrame;
  const bed=mix.practice?Music.samples(frame,count,mix.start,1,rate):null;
  const channels=Array.from({length:mix.channels},()=>bed?bed.slice():new Float32Array(size));
  for(const p of mix.parts){
   const from=Math.max(0,p.start-frame)*perFrame;
   const until=Math.min(count,p.start+p.d-frame)*perFrame;
   if(until<=from)continue;
   const offset=(frame-p.start+p.offset)*perFrame;
   const ratio=p.audio.rate/rate;
   for(let c=0;c<channels.length;c++){
    const buffer=channels[c],src=p.audio.pcm[c]||p.audio.pcm[0];
    for(let i=from;i<until;i++){
     const x=(offset+i)*ratio,j=Math.floor(x);
     if(j>=src.length)break;
     const a=src[j],b=src[j+1]??a;
     buffer[i]+=(a+(b-a)*(x-j))*p.gain
    }
   }
  }
  for(const data of channels)for(let i=0;i<size;i++){
   const v=data[i]*volume;
   data[i]=Number.isFinite(v)?(limit?Math.max(-1,Math.min(1,v)):v):0
  }
  return channels
 }
 function interleave(channels){
  if(channels.length===1)return channels[0];
  const [l,r]=channels,out=new Float32Array(2*l.length);
  for(let i=0;i<l.length;i++){out[i*2]=l[i];out[i*2+1]=r[i]}
  return out
 }
 const peaks=new WeakMap();
 function envelope(audio){
  if(peaks.has(audio))return peaks.get(audio);
  const values=new Float32Array(Math.ceil(audio.pcm[0].length/128));
  for(const data of audio.pcm)for(let j=0;j<data.length;j++){
   const v=Math.abs(data[j]);
   if(v>values[j>>7])values[j>>7]=v
  }
  peaks.set(audio,values);return values
 }
 function wave(audio,skip,d,width,gain){
  const data=envelope(audio),bars=Math.max(1,Math.min(4200,Math.ceil(width/2.5)));
  const offset=skip*audio.rate/3840,stride=d*audio.rate/3840/bars;
  let path='';
  for(let i=0;i<bars;i++){
   let peak=0;
   for(let j=Math.floor(offset+i*stride);j<offset+(i+1)*stride&&j<data.length;j++)peak=Math.max(peak,data[j]);
   const h=1+48*Math.sqrt(Math.min(1,peak*gain/100));
   path+='M'+i+' '+(50-h).toFixed(1)+'v'+(2*h).toFixed(1)
  }
  return '<svg class="wave" viewBox="0 0 '+bars+' 100" preserveAspectRatio="none"><path stroke="#68efcb" stroke-width=".7" d="'+path+'"/></svg>'
 }
 return {rate,perFrame,plan,samples,interleave,gainOf,wave,envelope}
})();
if(typeof module!=='undefined')module.exports=Mixer;
