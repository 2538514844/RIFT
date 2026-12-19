// Portable media projects keep binary payloads out of JSON and undo history.
const ProjectFile=(()=>{
 const signature='RIFT05\n', headerLimit=45000000;
 const invalid=()=>new Error('工程不完整或格式不支持，请检查文件');
 function describe(pool,originals=[]){
  return pool.slice(8).map(({name,src,file,kind,frames,fps,nativeFrames})=>{
   if(!file)return {name,src};
   originals.push(file);
   return {name,kind,frames,bytes:file.size,type:file.type,...(fps===60?{fps,nativeFrames}:{})}
  });
 }
 function save(doc,pool,playhead){
  const originals=[];
  const assets=describe(pool,originals);
  const data={doc,assets,playhead};
  if(!validate(doc,assets))throw new Error('工程数据异常，无法保存，请先撤销上一步');
  const json=JSON.stringify(data,null,originals.length?0:2);
  const header=new TextEncoder().encode(json);
  if(header.length>headerLimit)throw new Error('工程描述过大，请移除未用的图片');
  if(!originals.length)return {blob:new Blob([header],{type:'application/json'}),ext:'rift.json'};
  const size=new DataView(new ArrayBuffer(4));
  size.setUint32(0,header.length,true);
  return {blob:new Blob([signature,size,header,...originals],{type:'application/octet-stream'}),ext:'rift'}
 }
 async function load(file,signal,status){
  if(file.size>MediaFiles.maxBytes+headerLimit+11)throw invalid();
  const packed=await file.slice(0,signature.length).text()===signature;
  let offset=0,size=file.size;
  if(packed){
   if(file.size<11)throw invalid();
   size=new DataView(await file.slice(7,11).arrayBuffer()).getUint32(0,true);
   offset=11
  }
  if(size>headerLimit||size+offset>file.size)throw invalid();
  const {doc,assets,playhead}=JSON.parse(await file.slice(offset,offset+size).text());
  if(!validate(doc,assets))throw invalid();
  offset+=size;
  const pool=[];
  for(const entry of assets){
   signal?.throwIfAborted();
   status?.(entry.name);
   if(entry.kind){
    if(!packed||offset+entry.bytes>file.size)throw invalid();
    const source=file.slice(offset,offset+entry.bytes,entry.type);
    const item=await MediaFiles.open(source,pool,signal,entry.name);
    if(item.kind!==entry.kind||item.frames!==entry.frames||item.kind==='video'&&(item.fps!==(entry.fps||30)||entry.nativeFrames!==undefined&&entry.nativeFrames!==item.nativeFrames))throw invalid();
    pool.push(item);offset+=entry.bytes
   }else{
    const img=await MediaFiles.image(entry.name,entry.src);
    if(img.width*img.height>MediaFiles.remaining(pool).pixels)throw new MediaFiles.Problem('图片总量超限，已保留当前工程');
    pool.push(img)
   }
  }
  if(offset!==file.size)throw invalid();
  for(const p of doc.parts||[])if(Tracks.isAudio(p.lane)&&!pool[p.asset-8]?.audio)throw invalid();
  return {doc,pool,frame:Number.isInteger(playhead)?playhead:0}
 }
 return {save,load,describe}
})();
