// The zoom slider is logarithmic so short clips and ten-minute projects have the same precision.
const TimeScale=(()=>{
 const maximum=(total,width)=>Math.max(4,Math.ceil(total*28/Math.max(1,width)));
 const ratio=(slider,max)=>max**(slider/1000);
 const value=(zoom,max)=>Math.round(1000*Math.log(zoom)/Math.log(max));
 function anchor(width,scroll,oldZoom,newZoom,playhead,mouse){
  const pos=playhead*width*oldZoom-scroll;
  const x=mouse??(pos>=0&&pos<=width?pos:width/2);
  return Math.max(0,Math.min(width*(newZoom-1),(scroll+x)*newZoom/oldZoom-x))
 }
 function ticks(total,width,scroll,view){
  const scale=width/total;
  const major=[1,2,5,10,15,30,60,90,150,300,450,900,1800,3600,9000,18000].find(n=>n*scale>=74)||18000;
  const minor=[1,2,3,5,10,15,30,60,90,150,300,450,900,1800,3600,9000,18000].find(n=>major%n===0&&n*scale>=6)||major;
  const start=Math.max(0,Math.floor((scroll-view/2)/scale/major)*major);
  const end=Math.min(total,Math.ceil((scroll+1.5*view)/scale));
  const result=[];
  for(let n=start;n<end;n+=minor)result.push({n,big:n%major===0});
  return result
 }
 return {maximum,ratio,value,anchor,ticks}
})();
if(typeof module!=='undefined')module.exports=TimeScale;
