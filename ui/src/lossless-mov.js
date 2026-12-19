// QuickTime PNG + little-endian PCM. One video frame or audio block per chunk.
// Browser video encoders commonly subsample colour, so retain RGB via the native PNG writer.
function createLosslessMov(width,height,channels){
 const ascii=s=>new TextEncoder().encode(s),zero=n=>new Uint8Array(n);
 const u16=n=>Uint8Array.of(n>>>8,n),u32=n=>Uint8Array.of(n>>>24,n>>>16,n>>>8,n);
 function join(items){
  const out=zero(items.reduce((n,a)=>n+a.length,0));
  let pos=0;
  for(const a of items){out.set(a,pos);pos+=a.length}
  return out
 }
 const atom=(type,...items)=>join([u32(8+items.reduce((n,a)=>n+a.length,0)),ascii(type),...items]);
 const full=(type,...items)=>atom(type,u32(0),...items);
 const matrix=join([u32(65536),zero(12),u32(65536),zero(12),u32(0x40000000)]);
 const header=atom('ftyp',ascii('qt  '),u32(0),ascii('qt  '));
 const chunks=[],frames=[],sounds=[];
 let position=header.length+8;
 function append(blob,list,count){
  if(position+blob.size>1024**3)throw new RangeError('无损 MOV 超过 1 GiB，请分段导出或选择高画质');
  list.push({pos:position,size:blob.size,count});
  chunks.push(blob);position+=blob.size
 }
 async function video(surface){
  const png=await surface.convertToBlob({type:'image/png'});
  if(png.type!=='image/png')throw Error('无法无损保存视频帧');
  append(png,frames,1)
 }
 function audio(data){
  const raw=new ArrayBuffer(data.length*2),samples=new DataView(raw);
  for(let i=0;i<data.length;i++)samples.setInt16(i*2,Math.round(data[i]*(data[i]<0?32768:32767)),true);
  append(new Blob([raw]),sounds,data.length/channels)
 }
 function track(isVideo,duration){
  const list=isVideo?frames:sounds;
  const count=isVideo?frames.length:duration;
  const tkhd=atom('tkhd',u32(7),zero(8),u32(isVideo?1:2),zero(4),u32(duration),zero(12),
   u16(isVideo?0:256),zero(2),matrix,u32(isVideo?width*65536:0),u32(isVideo?height*65536:0));
  const mdhd=full('mdhd',zero(8),u32(48000),u32(duration),zero(4));
  const handler=full('hdlr',ascii('mhlr'),ascii(isVideo?'vide':'soun'),zero(12),zero(1));
  const dref=full('dref',u32(1),atom('url ',u32(1)));
  const entry=isVideo?
   atom('png ',zero(6),u16(1),zero(16),u16(width),u16(height),u32(72*65536),u32(72*65536),
    zero(4),u16(1),u16(0x0350),ascii('NG'),zero(28),u16(24),u16(65535)):
   atom('sowt',zero(6),u16(1),zero(8),u16(channels),u16(16),zero(4),u32(48000*65536));
  const runs=[];
  list.forEach((c,i)=>{
   if(!i||c.count!==list[i-1].count)runs.push(join([u32(i+1),u32(c.count),u32(1)]))
  });
  const table=atom('stbl',
   full('stsd',u32(1),entry),
   full('stts',u32(1),u32(count),u32(isVideo?1600:1)),
   full('stsc',u32(runs.length),join(runs)),
   full('stsz',u32(isVideo?0:channels*2),u32(count),isVideo?join(list.map(c=>u32(c.size))):zero(0)),
   full('stco',u32(list.length),join(list.map(c=>u32(c.pos)))));
  const info=atom('minf',isVideo?atom('vmhd',u32(1),zero(8)):full('smhd',zero(4)),atom('dinf',dref),table);
  return atom('trak',tkhd,atom('mdia',mdhd,handler,info))
 }
 function finish(){
  const duration=frames.length*1600;
  if(!duration||channels&&sounds.reduce((n,c)=>n+c.count,0)!==duration)throw Error('无损视频音画时长不一致');
  const mvhd=full('mvhd',zero(8),u32(48000),u32(duration),u32(65536),u16(256),zero(10),matrix,zero(24),u32(3));
  const moov=atom('moov',mvhd,track(true,duration),channels?track(false,duration):zero(0));
  return new Blob([header,u32(position-header.length),ascii('mdat'),...chunks,moov],{type:'video/quicktime'})
 }
 return {video,audio,finish,get size(){return position}}
}
