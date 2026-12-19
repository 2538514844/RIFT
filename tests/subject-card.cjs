// Original voxel-style character and a shaded mug with a hollow handle.
// The labelled support is used for metrics only and is never supplied to RIFT.
const {file,run}=require('./fixtures.cjs');
function card(kind='block',w=384,h=216){
 const pixels=new Uint8ClampedArray(w*h*4),truth=new Uint8Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x,u=x/w*384,v=y/h*216;
  let c=[32+v/8,76+u/15,110+v/5];
  if(v>168)c=[22,74+u/17,81+v/12];
  const rect=(l,t,r,b)=>u>=l&&u<r&&v>=t&&v<b;
  const set=color=>{c=color;truth[i]=1};
  if(kind==='block'){
   if(rect(159,133,187,190)||rect(198,133,226,190))set([55,39,106]);
   if(rect(154,180,187,196)||rect(198,180,231,196))set([255,179,52]);
   if(rect(144,80,241,140))set([243,76,45]);
   if(rect(144,120,241,140))set([245,147,73]);
   if(rect(160,77,225,153))set([170,47,105]);
   if(rect(160,90,166,153)||rect(219,90,225,153))set([227,66,34]);
   if(rect(171,93,215,100)||rect(190,96,196,119))set([255,200,75]);
   if(rect(161,20,224,83))set([249,160,91]);
   if(rect(161,20,224,39)||rect(161,39,170,59)||rect(194,39,214,48))set([68,30,61]);
   if(rect(175,53,184,63)||rect(204,53,213,63))set([35,23,51]);
   if(rect(157,74,228,86)||rect(213,86,228,106))set([250,209,59]);
   if(rect(286,62,317,93))c=[243,76,45]
  }else{
   const ring=Math.hypot((u-232)/44,(v-112)/38);
   if(ring<1&&ring>.7)set([224,82,28]);
   if(rect(110,60,228,154)||((u-169)/59)**2+((v-154)/17)**2<=1||
     ((u-169)/59)**2+((v-60)/17)**2<=1)set([238-Math.abs(u-148)*.8,100-Math.abs(u-142)*.45,35+v/8]);
   if(((u-169)/53)**2+((v-60)/12)**2<=1)set([90,42,19]);
   if(rect(128,85,134,137))set([254,186,122]);
   // A touching object with a different colour, removable with a negative seed.
   if(rect(76,110,110,154))c=[121,182,89]
  }
  pixels.set([...c,255],i*4)
 }
 return {pixels,truth,w,h}
}
function write(kind){
 const {pixels,w,h}=card(kind);
 run(['-f','rawvideo','-s',w+'x'+h,'-pix_fmt','rgba','-i','pipe:0','-frames:v','1',file(kind+'.png')],pixels)
}
function metrics({runs,w,h},truth){
 const selected=new Uint8Array(w*h);
 for(let i=0;i<runs.length;i+=2)selected.fill(1,runs[i],runs[i]+runs[i+1]);
 let intersection=0,union=0;
 for(let i=0;i<truth.length;i++){if(selected[i]&&truth[i])intersection++;if(selected[i]||truth[i])union++}
 return {iou:intersection/union,selected}
}
module.exports={card,write,metrics};
