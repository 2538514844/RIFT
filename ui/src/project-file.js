// Portable media projects keep binary payloads out of JSON and undo history.
const ProjectFile=(()=>{
 const signature='RIFT05\n', precision='RIFT06\n', headerLimit=45000000, alphaLimit=96*1024**2;
 const invalid=()=>new Error('工程不完整或格式不支持，请检查文件');
 const crcTable=Uint32Array.from({length:256},(_,i)=>{
  for(let n=0;n<8;n++)i=(i>>>1)^((i&1)?0xedb88320:0);
  return i
 });
 function crc32(bytes){
  let value=-1;
  for(const b of bytes)value=(value>>>8)^crcTable[(value^b)&255];
  return (value^-1)>>>0
 }
 // Only known matte fields are eligible for attachments. Project-supplied
 // strings are never interpreted as filenames or URLs.
 function transform(doc,convert){
  function refinement(r){
   if(!r||![1,2].includes(r.v)||!Array.isArray(r.frames)||r.frames.length>36000)throw invalid();
   return {...r,frames:r.frames.map(f=>{
    if(!Array.isArray(f?.layers)||f.layers.length>9)throw invalid();
    const frame={...f,layers:f.layers.map(l=>{
     const layer={...l};
     for(const k of ['base','scene','auto','mask','value','guard','excluded','originalRGB','shiftR','shiftG','shiftB'])if(k in layer)layer[k]=convert(layer[k]);
     return layer
    })};
    if('tint' in frame){
     if(!Array.isArray(frame.tint)||frame.tint.length!==3)throw invalid();
     frame.tint=frame.tint.map(convert)
    }
    return frame
   })}
  }
  function shape(s){
   if(s?.region?.alpha===undefined)return s;
   return {...s,region:{...s.region,alpha:convert(s.region.alpha)}}
  }
  function item(p){
   if(!p?.mask)return p;
   const m=shape({...p.mask});
   if(m.frames)m.frames=m.frames.map(q=>({...q,shape:shape(q.shape)}));
   if(m.track?.v===3)m.track={...m.track,samples:m.track.samples.map(s=>{
    if(!Array.isArray(s)||s.length!==4)throw invalid();
    return [s[0],s[1],s[2],convert(s[3])]
   }),...(m.track.refine!==undefined?{refine:refinement(m.track.refine)}:{})};
   return {...p,mask:m}
  }
  const result={...doc};
  for(const key of ['clips','parts','flashes'])if(doc[key])result[key]=doc[key].map(item);
  return result
 }
 function pack(doc){
  const index=[],blocks=[],known=new Map();
  let size=0,total=0;
  const head=transform(doc,code=>{
   if((total+=code.length)>4*alphaLimit)throw Error('原片蒙版引用过多，请将工程分段保存');
   if(known.has(code))return known.get(code);
   const bytes=VideoMatte.bytes(code),id=index.length;
   if((size+=bytes.length)>alphaLimit||id>=100000)throw Error('原片蒙版数据过大，请缩短范围或分段保存');
   known.set(code,id);index.push([bytes.length,crc32(bytes)]);blocks.push(bytes);
   return id
  });
  return {head,index,blocks}
 }
 async function unpack(file,offset,index,doc){
  if(!Array.isArray(index)||!index.length||index.length>100000)throw invalid();
  let length=0;
  for(const row of index){
   if(!Array.isArray(row)||row.length!==2||!row.every(Number.isSafeInteger)||
      row[0]<0||row[0]>36*1024**2||(length+=row[0])>alphaLimit)throw invalid()
  }
  if(offset+length>file.size)throw invalid();
  const data=new Uint8Array(await file.slice(offset,offset+length).arrayBuffer());
  let cursor=0;
  const entries=index.map(([size,crc])=>{
   const bytes=data.subarray(cursor,cursor+size);cursor+=size;
   if(crc32(bytes)!==crc)throw Error('原片蒙版校验失败，已保留当前工程');
   return VideoMatte.encode(bytes)
  });
  const seen=new Set();
  let total=0;
  const resolved=transform(doc,id=>{
   if(!Number.isInteger(id)||id<0||id>=entries.length||(total+=entries[id].length)>4*alphaLimit)throw invalid();
   seen.add(id);return entries[id]
  });
  if(seen.size!==index.length)throw invalid();
  return {resolved,length}
 }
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
  if(!validate(doc,assets))throw new Error('工程数据异常，无法保存，请先撤销上一步');
  const {head,index,blocks}=pack(doc);
  const data={doc:head,assets,playhead,...(index.length?{alphaV1:index}:{})};
  const json=JSON.stringify(data,null,originals.length?0:2);
  const header=new TextEncoder().encode(json);
  if(header.length>headerLimit)throw new Error('工程描述过大，请移除未用的图片');
  if(!originals.length&&!blocks.length)return {blob:new Blob([header],{type:'application/json'}),ext:'rift.json'};
  const size=new DataView(new ArrayBuffer(4));
  size.setUint32(0,header.length,true);
  return {blob:new Blob([blocks.length?precision:signature,size,header,...blocks,...originals],{type:'application/octet-stream'}),ext:'rift'}
 }
 async function load(file,signal,status){
  const magic=await file.slice(0,signature.length).text(),high=magic===precision,packed=high||magic===signature;
  if(file.size>MediaFiles.maxBytes+headerLimit+11+(high?alphaLimit:0))throw invalid();
  let offset=0,size=file.size;
  if(packed){
   if(file.size<11)throw invalid();
   size=new DataView(await file.slice(7,11).arrayBuffer()).getUint32(0,true);
   offset=11
  }
  if(size>headerLimit||size+offset>file.size)throw invalid();
  const data=JSON.parse(await file.slice(offset,offset+size).text());
  const {assets,playhead}=data;
  let doc=data.doc;
  offset+=size;
  if(high){
   signal?.throwIfAborted();
   const {resolved,length}=await unpack(file,offset,data.alphaV1,doc);
   doc=resolved;offset+=length
  }else if(data.alphaV1!==undefined)throw invalid();
  if(!validate(doc,assets))throw invalid();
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
  for(const c of doc.clips.concat(doc.parts||[]))if(c.anchor25&&!Anchor25.valid(c.anchor25,pool[c.anchor25.asset-8]))
   throw Error('锚点与原片尺寸或帧率不符');
  for(const p of doc.parts||[])if(Tracks.isAudio(p.lane)&&!pool[p.asset-8]?.audio)throw invalid();
  return {doc,pool,frame:Number.isInteger(playhead)?playhead:0}
 }
 return {save,load,describe}
})();
