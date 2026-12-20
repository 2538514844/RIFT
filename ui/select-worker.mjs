// Bundled as a classic, local worker. Only data enters this entry point.
self.onmessage=({data:{pixels,w,h,map,near}})=>{
 try{
  const result=near?MotionCut.predict(pixels,w,h,near):LocalCut.suggest(pixels,w,h,[0,0,1,1],map);
  self.postMessage({result})
 }catch(e){self.postMessage({error:String(e.message||e).slice(0,180)})}
};
