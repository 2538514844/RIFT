// Deterministic local test cards. A row of binary cells lets tests read every frame number.
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const dir=resolve(__dirname,'../node_modules/verify/cards');
const ffmpeg=process.env.RIFT_FFMPEG||'ffmpeg';
const file=name=>join(dir,name);
const width=384,height=216,frames=360;
function run(args,input){
 return execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-y',...args],{input,maxBuffer:160e6})
}
function card(frame){
 const buf=Buffer.alloc(width*height*3);
 function box(x,y,w,h,r,g,b){
  for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
   const k=(j*width+i)*3;buf[k]=r;buf[k+1]=g;buf[k+2]=b
  }
 }
 box(0,0,width,height,28,125,179);
 for(let y=0;y<height;y++)box(0,y,width,1,25,90+Math.floor(y/4),150+Math.floor(y/4));
 box(frame%360,180,24,12,250,195,70);
 box(144,44,96,128,227,94,52);
 box(159,64,18,14,252,238,205);box(207,64,18,14,252,238,205);
 box(169,88,46,6,40,25,35);
 for(let i=0;i<10;i++){
  const color=frame&(1<<i)?245:12;
  box(12+i*36,6,28,24,color,color,color)
 }
 const segments=['abcdef','bc','abdeg','abcdg','bcfg','acdfg','acdefg','abc','abcdefg','abcdfg'];
 const bars=[[2,0,16,3],[16,2,3,16],[16,20,3,16],[2,35,16,3],[1,20,3,16],[1,2,3,16],[2,17,16,3]];
 String(frame).padStart(3,'0').split('').forEach((n,j)=>bars.forEach(([x,y,w,h],i)=>{
  if(segments[n].includes('abcdefg'[i]))box(156+j*26+x,116+y,w,h,255,255,255)
 }));
 return buf
}
function frameNumber(buf,w=width,h=height,offset=0){
 let result=0;
 for(let i=0;i<10;i++){
  const index=offset+(Math.floor(18*h/height)*w+Math.floor((26+36*i)*w/width))*3;
  if(buf[index]>130)result|=1<<i
 }
 return result
}
function generate(){
 fs.mkdirSync(dir,{recursive:true});
 const raw=file('frames.rgb'),fd=fs.openSync(raw,'w');
 try{for(let i=0;i<frames;i++)fs.writeSync(fd,card(i))}finally{fs.closeSync(fd)}
 const input=['-f','rawvideo','-pix_fmt','rgb24','-s',width+'x'+height,'-r','30','-i',raw];
 const tone=(every,freq)=>{
  const pcm=Buffer.alloc(frames*1600*2*2);
  for(let i=0;i<frames*1600;i++){
   const p=i%(every*1600);
   if(p>=2400)continue;
   const amp=Math.sin(Math.PI*p/2400)*19000;
   pcm.writeInt16LE(Math.round(amp*Math.sin(2*Math.PI*freq*p/48000)),i*4);
   pcm.writeInt16LE(Math.round(amp*Math.sin(2*Math.PI*freq*2*p/48000)),i*4+2)
  }
  return pcm
 };
 const sound=['-f','s16le','-ar','48000','-ac','2','-i','pipe:0'];
 run([...sound,file('beats.wav')],tone(15,1000));
 run([...sound,'-ar','44100',file('tune.wav')],tone(30,440));
 run(['-i',file('tune.wav'),'-t','2',file('song.mp3')]);
 const avc=['-c:v','libx264','-pix_fmt','yuv420p','-bf','3','-g','45','-crf','15','-preset','veryfast'];
 run([...input,'-i',file('beats.wav'),...avc,'-c:a','pcm_s16le',file('clock.mov')]);
 run(['-i',file('clock.mov'),'-c:v','copy','-c:a','aac','-b:a','160k',file('clock.mp4')]);
 run(['-i',file('clock.mov'),'-c:v','libvpx-vp9','-speed','5','-threads','3','-c:a','libopus',file('clock.webm')]);
 run([...input,'-t','2','-r','25',...avc,file('25.mp4')]);
 run([...input,'-t','2','-vf','select=not(eq(n\\,21))','-vsync','vfr',...avc,file('vfr.mp4')]);
 run([...input,'-frames:v','1',file('still.png')]);
 const mask=Buffer.alloc(width*height);
 for(let y=44;y<172;y++)mask.fill(255,y*width+144,y*width+240);
 for(let y=44;y<172;y++)mask[y*width+143]=128;
 run(['-f','rawvideo','-s',width+'x'+height,'-pix_fmt','gray','-i','pipe:0','-frames:v','1',file('mask.png')],mask);
 fs.unlinkSync(raw);
 fs.writeFileSync(file('ready'),'1')
}
if(require.main===module)generate();
module.exports={generate,dir,file,run,card,frameNumber,width,height,frames};
