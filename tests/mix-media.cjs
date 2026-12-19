// Source clips and score for the edit acceptance run. Test-only dependencies.
const {file,dir,run}=require('./fixtures.cjs');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const fs=require('node:fs');
const clips=['Dusk.mp4','Frost.mp4'],song='Pulse.wav';
const W=960,H=540;
function draw(g,frame,blue){
 const t=(frame-72)/60,spin=blue?-1:1,beat=1-(frame%24)/24;
 const C=blue?['#182555','#754ec0','#fe97cb','#53fcfc','#c4faff','#1963aa','#192053']:
  ['#352157','#c64b70','#ffb667','#ff542f','#ffdb75','#b52235','#511c3e'];
 const [sky,horizon,light,trim,shine,mid,shadow]=C;
 function box(x,y,w,h,c){g.fillStyle=c;g.fillRect(x,y,w,h)}
 function path(pts,c){
  g.fillStyle=c;g.beginPath();for(const [x,y] of pts)g.lineTo(x,y);g.closePath();g.fill()
 }
 function disk(x,y,r,c){g.fillStyle=c;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill()}
 function grad(y,h,a,b){const fill=g.createLinearGradient(0,y,0,y+h);fill.addColorStop(0,a);fill.addColorStop(1,b);return fill}
 const rand=n=>{const f=12079*Math.sin(n*17.79+6);return f-Math.floor(f)};
 box(0,0,W,H,grad(0,346,sky,light));
 const sun=blue?672:257;
 disk(sun,178,101,shine+'1f');disk(sun,178,87,shine+'33');disk(sun,178,76,'#fff1c8');
 for(let i=0;i<7;i++)box(sun-82,180+i*10,164,i+1,horizon+'77');
 for(let i=0;i<93;i++)box(rand(i)*W,rand(i+194)*160,1+i%3,1+i%3,'#fff8e861');
 for(let j=0;j<3;j++){
  const unit=36+j*26,base=314+j*24;
  for(let i=-5;i<36;i++){
   const x=i*unit+t*spin*(9+14*j);
   const v=base-50-rand(i+87*j)*144;
   const dark=[horizon,'#402750','#1b183a'][j];
   box(x,v,unit-3,base-v,dark);
   box(x+6,v-8,unit*.4,9,dark);box(x+7,v-32,2,32,dark);
   box(x+2,v+1,unit-6,3,light+'61');
   if(j===0)continue;
   for(let row=0;row<8;row++)for(let col=0;col<4;col++){
    if(rand(i*180+col+row*4)<.67)continue;
    box(x+7+col*15,v+13+row*14,9,4,(blue?'#8bfbff':'#ffb169')+'95')
   }
  }
 }
 box(0,349,W,191,grad(349,191,'#462858','#0b0c21'));
 for(let i=-14;i<=14;i++){
  const x=i*70+t*spin*35;
  path([[480+x*.45,349],[481+x*.45,349],[483+x*1.8,H],[479+x*1.8,H]],'#a482e72f')
 }
 for(const y of [353,362,376,401,439,493])box(0,y,W,2,'#ceb4ee26');
 for(let i=-4;i<15;i++){
  const x=i*114+t*spin*71;
  box(x,315,10,57,'#151326');box(x,318,10,7,shine)
 }
 box(0,311,W,10,'#16142f');box(0,310,W,2,light);box(0,363,W,3,trim+'96');
 // Moving armour, feet, scarf and light. The contact pose has a clean silhouette.
 const u=t*9,hit=Math.max(0,1-Math.abs(t)*5);
 const x=480+spin*(Math.sin(t*3)*97+22*Math.sin(t*6)),y=478-24*Math.abs(Math.sin(u))-Math.max(0,Math.sin(t*5))*65;
 const scale=1-.10*(1-Math.cos(t*3));
 g.save();g.translate(x,474);g.scale(scale,.14);disk(0,0,140,'#0c081fbf');g.restore();
 for(let i=0;i<32;i++){
  const dx=rand(72+i)*2-1,dy=rand(31+i)*2-1,r=hit*130+125;
  box(x+r*dx*1.65,y-205+r*dy,3+rand(i)*6,2+rand(i)*6,shine+(hit>.25?'d0':'45'))
 }
 g.save();g.translate(x,y);g.scale(scale,scale);g.rotate(.1*Math.sin(t*4)*spin);g.translate(-480,-478);
 const ink='#0e1028',navy='#262444',steel='#3b4169',edge='#777bad';
 for(let i=0;i<2;i++){
  const sign=i===0?-1:1;
  g.save();g.translate(480+sign*36,347);g.rotate(sign*.4*Math.sin(u));g.translate(-480-sign*36,-347);
  const a=i?486:412;
  box(a,339,62,139,ink);box(a+4,345,54,104,navy);box(a+8,371,45,46,steel);
  box(a+6,377,50,6,mid);box(a+11,391,37,8,navy);box(a+7,419,48,13,shadow);
  const b=i?486:404;
  box(b,438,70,40,ink);box(b+4,442,62,26,mid);box(b+5,442,60,8,trim);box(b+5,467,60,6,shine);
  g.restore()
 }
 box(400,190,160,169,ink);box(405,194,150,155,shadow);
 box(412,199,136,124,mid);box(430,208,100,100,navy);box(438,236,84,66,ink);
 box(430,209,100,11,trim);box(452,247,56,11,shine);box(452,258,10,18,trim);box(475,258,10,29,trim);
 box(406,311,148,19,ink);box(458,309,44,23,edge);box(464,315,32,11,ink);box(472,316,16,8,shine);
 for(let i=0;i<2;i++){
  const a=i?555:362;
  g.save();g.translate(a+22,210);g.rotate((i?-.45:.45)*Math.sin(u));g.translate(-a-22,-210);
  box(a,202,43,130,ink);box(a+3,207,37,51,mid);box(a+4,207,35,13,trim);
  box(a+9,212,7,33,shine);box(a+5,268,33,59,navy);box(a+4,273,35,25,steel);
  box(a+5,287,33,8,trim);box(a+9,302,26,8,edge);
  g.restore()
 }
 box(413,68,134,124,ink);box(418,73,124,112,navy);
 box(418,73,124,9,edge);box(425,82,110,24,steel);
 box(428,97,104,14,mid);box(450,83,60,12,navy);box(470,82,20,20,shine);
 box(424,114,112,51,ink);box(432,124,96,23,trim);box(438,130,84,12,shine);
 box(443,130,74,7,'#fff9ef');box(472,136,16,15,ink);
 box(426,156,22,18,steel);box(512,156,22,18,steel);
 box(405,178,150,24,mid);box(405,178,150,7,shine);box(414,190,119,7,trim);
 box(507,191,32,49,trim);box(508,194,9,43,shine);box(518,224,21,6,shadow);
 g.restore();
 for(let i=0;i<52;i++){
  const k=rand(i+218),dx=rand(i+55)*1050-45;
  box(dx+(t*140*k+1050)%1050-525,525-((t+2)*84*k+i*67)%510,2+k*6,2+k*5,shine+'92')
 }
 // Foreground blade strike stops outside the subject at the marked frame.
 const blade=Math.max(0,1-Math.abs(t-.045)*4.1);
 g.save();if(blue){g.translate(W,0);g.scale(-1,1)}
 g.translate(101+blade*87,584-blade*161);
 g.rotate(.32+blade*.33+.18*Math.cos(t*4));
 box(-20,-215,40,315,ink);box(-13,-210,26,196,trim);box(-5,-206,9,193,shine);
 box(-59,-12,118,22,ink);box(-51,-7,102,7,shine);
 box(-44,22,88,103,navy);box(-38,25,68,29,steel);box(-27,56,63,12,trim);
 g.restore();
 if(hit>0)for(let i=0;i<26;i++){
  const a=i*2.4,r=170+130*rand(i+26),dr=hit*(22+64*rand(i+3));
  g.save();g.translate(480+Math.cos(a)*r*1.47,260+Math.sin(a)*r*1.47);g.rotate(a);
  path([[0,-2],[dr,0],[0,2]],shine);g.restore()
 }
 box(0,0,W,4,trim);box(0,H-4,W,4,mid);
 for(let i=0;i<10;i++)box(35+i*17,34,14,6,i<7+beat*2?shine:sky);
 for(let i=0;i<6;i++)box(W-35-(i+1)*29,34,25,6,i<4?trim:shadow)
}
function score(){
 const rate=48000,b=rate*.4,pcm=Buffer.alloc(16*b*4);
 const note=m=>440*2**((m-69)/12),tau=2*Math.PI;
 const main=[69,76,81,76,72,76,79,81,69,76,81,84,86,84,81,76,65,72,77,81,79,77,72,77,67,74,79,83,86,83,79,74];
 let seed=127;
 for(let i=0;i<16*b;i++){
  const beat=Math.floor(i/b),e=i%b/rate,t=i/rate,k=Math.floor(i/(b/2)),r=e%.2;
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const noise=seed/2147483648-1;
  const strike=beat===3||beat===11;
  const f=note([33,33,29,31][Math.floor(beat/4)]);
  const kick=Math.sin(tau*(49*e-3.1*Math.exp(-62*e)))*Math.exp(-14*e)*.72;
  const hat=noise*Math.exp(-72*r)*(e>=.2?.21:.07);
  const snare=beat%2?(noise*.4+Math.sin(181*tau*e)*.19)*Math.exp(-23*e):0;
  const bass=(Math.sin(f*tau*e)+.32*Math.sin(2*f*tau*e))*(1-Math.exp(-45*e))*Math.exp(-3.7*e)*.45;
  const slam=strike?(noise*.6+Math.sin(tau*(88*e+3*Math.sin(e*10)))*.3)*Math.exp(-9*e):0;
  const melody=(delay,detune)=>{
   const j=k-(r<delay?1:0),s=(r+.2-delay)%.2;
   if(j<0)return 0;
   const v=tau*note(main[j])*s*detune;
   return (Math.sin(v)+.2*Math.sin(2*v)+.14*Math.sin(3*v))*Math.exp(-10*s)*Math.min(1,s*320)
  };
  for(let ch=0;ch<2;ch++){
   const arp=melody(0,1)*.32+melody(ch?.13:.075,ch?1.004:.996)*.145;
   const music=kick+bass+hat+snare+slam+arp;
   const fade=Math.min(1,t*150,(6.4-t)*7);
   pcm.writeInt16LE(Math.round(29600*fade*Math.tanh(music)),4*i+2*ch)
  }
 }
 run(['-f','s16le','-ar','48000','-ac','2','-i','pipe:0',file(song)],pcm)
}
async function generate(){
 const {createCanvas}=require('@napi-rs/canvas');
 fs.mkdirSync(dir,{recursive:true});
 score();
 for(const [index,name] of clips.entries()){
  const encoder=spawn(process.env.RIFT_FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-y','-f','rawvideo','-s',W+'x'+H,
   '-framerate','60','-pix_fmt','rgba','-i','pipe:0','-c:v','libx264','-threads','3','-preset','veryfast','-crf','15',
   '-pix_fmt','yuv420p','-bf','0','-g','60','-movflags','+faststart',file(name)],{stdio:['pipe','ignore','inherit'],windowsHide:true});
  const done=once(encoder,'close');
  const c=createCanvas(W,H),g=c.getContext('2d');
  for(let frame=0;frame<192;frame++){
   draw(g,frame,index===1);
   if(!encoder.stdin.write(Buffer.from(c.data())))await once(encoder.stdin,'drain')
  }
  encoder.stdin.end();
  const [code]=await done;
  if(code)throw Error('FFmpeg '+code)
 }
}
if(require.main===module)generate().catch(err=>{console.error(err);process.exitCode=1});
module.exports={generate,clips,song};
