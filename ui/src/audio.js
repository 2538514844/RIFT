// Original 120 bpm practice loop, synthesized locally. The waveform is sampled from the same PCM.
const Music=(()=>{
 const rate=22050, dur=24, pcm=new Float32Array(rate*dur),tau=Math.PI*2;
 let random=23423;
 const fade=t=>Math.min(1,t*60);
 for(let i=0;i<pcm.length;i++){
   const t=i/rate,b=t%.5,n=Math.floor(t*4),u=t%.25,bar=Math.floor(t/2)%4;
   const root=[110,130.8128,97.9989,87.307][bar],f=root*[2,3,4,3,2,3,2.3784,4][n%8];
   random=(random*16807)%2147483647;let noise=random/1073741824-1;
   let kick=.52*Math.sin(tau*(54*b+2.6*(1-Math.exp(-36*b))))*Math.exp(-16*b);
   let snare=t%1>.5?noise*.2*Math.exp(-24*b):0;
   let top=noise*(n%2?.105:.055)*Math.exp(-82*u);
   let keys=.116*(Math.sin(tau*f*u)+.23*Math.sin(2*tau*f*u))*Math.exp(-8*u)*fade(u);
   let bass=.22*Math.sin(tau*root*b/2)*Math.exp(-6*b)*fade(b);
   pcm[i]=(kick+snare+top+keys+bass)*Math.min(1,(dur-t)*50)
 }
 let ctx,gain,source;
 const amplitude=v=>v*.46;
 function level(v){if(gain)gain.gain.value=amplitude(v)}
 // Sample from the same loop by absolute project time, without accumulating rounding errors.
 function samples(frame,count,start,vol,sampleRate){
   const offset=(frame-start)*sampleRate/FPS, out=new Float32Array(count*sampleRate/FPS);
   const scale=amplitude(vol);
   for(let i=Math.max(0,-offset);i<out.length;i++){
     const pos=(offset+i)*rate/sampleRate%pcm.length, left=Math.floor(pos), mix=pos-left;
     out[i]=scale*(pcm[left]*(1-mix)+pcm[(left+1)%pcm.length]*mix)
   }
   return out
 }
 function stop(){if(source){source.stop();source.disconnect();source=null}}
 function play(frame,vol,start=0){
   stop();try{
    if(!ctx){ctx=new AudioContext();gain=ctx.createGain();gain.connect(ctx.destination)}
    ctx.resume();if(!Music.buffer){Music.buffer=ctx.createBuffer(1,pcm.length,rate);Music.buffer.copyToChannel(pcm,0)}
   source=ctx.createBufferSource();source.buffer=Music.buffer;source.loop=true;source.connect(gain);level(vol);
   source.start(ctx.currentTime+Math.max(0,start-frame)/FPS,Math.max(0,frame-start)/FPS%dur)
   }catch(e){console.warn(e)}
 }
 function wave(frames,w,skip=0){
   let d='',bars=Math.min(4200,Math.ceil(w/2.7)),stride=frames/FPS*rate/bars;
   const offset=Math.round(skip*rate/FPS);
   for(let i=0;i<bars;i++){let m=0;for(let j=0;j<stride;j+=Math.max(4,Math.floor(stride/100)))m=Math.max(m,Math.abs(pcm[(offset+Math.floor(i*stride+j))%pcm.length]));
    const h=3+46*Math.pow(m,.68); d+='M'+i+' '+(50-h).toFixed(1)+'v'+(2*h).toFixed(1)}
   return '<svg class="wave" viewBox="0 0 '+bars+' 100" preserveAspectRatio="none"><path stroke="#5dd6b1" stroke-width=".62" d="'+d+'"/></svg>'
 }
 return {play,stop,level,wave,samples}
})();
