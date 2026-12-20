// Original two-colour scene with an independently moving, textured subject.
const {card}=require('./subject-card.cjs');
const {file,run}=require('./fixtures.cjs');
const {w,h,pixels,truth}=card('block');
const name='motion-subject.mp4';
const transform=i=>({x:(i-36)*1.62,y:7*Math.sin((i-36)*.055),scale:1+(i-36)*.003,rot:(i-36)*.33});
function image(i){
 const p=transform(i),a=p.rot*Math.PI/180;
 const data=new Uint8ClampedArray(w*h*4),alpha=new Uint8Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const k=y*w+x,X=x-w/2-p.x,Y=y-h/2-p.y;
  const u=Math.round(w/2+(X*Math.cos(a)+Y*Math.sin(a))/p.scale);
  const v=Math.round(h/2+(Y*Math.cos(a)-X*Math.sin(a))/p.scale);
  const j=v*w+u;
  if(u>=0&&u<w&&v>=0&&v<h&&truth[j]){
   data.set(pixels.subarray(j*4,j*4+4),k*4);alpha[k]=255
  }else if(truth[k])data.set(y>168?[22,74+x/17,81+y/12,255]:[32+y/8,76+x/15,110+y/5,255],k*4);
  else data.set(pixels.subarray(k*4,k*4+4),k*4)
 }
 return {data,alpha}
}
function write(){
 const samples=Array.from({length:72},(_,i)=>Buffer.from(image(i).data.buffer));
 run(['-f','rawvideo','-pix_fmt','rgba','-s',w+'x'+h,'-framerate','60','-i','pipe:0','-c:v','libx264','-preset','ultrafast','-crf','12','-pix_fmt','yuv420p','-bf','0',file(name)],Buffer.concat(samples))
}
module.exports={image,w,h,write,name,transform};
