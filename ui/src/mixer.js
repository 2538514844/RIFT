// Mix only the requested project range. The same 48 kHz samples feed playback and export.
const Mixer=(()=>{
 const T=typeof module!=='undefined'?require('./tracks.js'):Tracks;
 const time=typeof module!=='undefined'?require('./time-map.js'):TimeMap;
 const rate=48000, perFrame=1600;
 const gainOf=clip=>clip.gain??(T.isOverlay(clip.lane)?0:100);
 function plan(doc,assets){
  const practice=doc.practice!==false,parts=[];
  const add=(c,start)=>{
   const audio=assets[c.asset]?.audio,gain=gainOf(c)/100;
   if(!audio||!gain||time.frozen(c)||doc.hide[c.lane||'v'])return;
   parts.push({audio,start,d:c.d,offset:c.sourceIn||0,gain,...(c.time?{source:c}:{})})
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
   if(p.source){
    // Interpolate each 1600-sample block between the very same frame boundaries
    // that select native video frames. Do not mix across cuts or held intervals.
    for(let i=from;i<until;i+=perFrame){
     const [a,b]=time.bounds(p.source,frame-p.start+i/perFrame);
     if(a===b)continue;
     const step=(b-a)*p.audio.rate/rate,base=a*p.audio.rate/30;
     for(let c=0;c<channels.length;c++){
      const buffer=channels[c],src=p.audio.pcm[c]||p.audio.pcm[0];
      for(let n=0;n<perFrame;n++){
       const x=base+step*n-(step<0?1:0),j=Math.floor(x);
       if(j<0||j>=src.length)continue;
       const s=src[j];
       buffer[i+n]+=(s+((src[j+1]??s)-s)*(x-j))*p.gain
      }
     }
    }
    continue
   }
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
 function wave(audio,skip,d,width,gain,source){
  if(source&&time.frozen(source))return '';
  const data=envelope(audio),bars=Math.max(1,Math.min(4200,Math.ceil(width/2.5)));
  const offset=skip*audio.rate/3840,stride=d*audio.rate/3840/bars;
  let path='';
  for(let i=0;i<bars;i++){
   let peak=0;
   function scan(a,b){
    for(let j=Math.max(0,Math.floor(a));j<b&&j<data.length;j++)peak=Math.max(peak,data[j])
   }
   if(source?.time){
    const first=skip-source.sourceIn+Math.floor(i*d/bars),end=skip-source.sourceIn+Math.ceil((i+1)*d/bars);
    for(let n=first;n<end;n++){
     const [a,b]=time.bounds(source,n);
     if(a!==b)scan(Math.min(a,b)*audio.rate/3840,Math.max(a,b)*audio.rate/3840)
    }
   }else scan(offset+i*stride,offset+(i+1)*stride);
   const h=1+48*Math.sqrt(Math.min(1,peak*gain/100));
   path+='M'+i+' '+(50-h).toFixed(1)+'v'+(2*h).toFixed(1)
  }
  return '<svg class="wave" viewBox="0 0 '+bars+' 100" preserveAspectRatio="none"><path stroke="#68efcb" stroke-width=".7" d="'+path+'"/></svg>'
 }
 return {rate,perFrame,plan,samples,interleave,gainOf,wave,envelope}
})();
if(typeof module!=='undefined')module.exports=Mixer;
