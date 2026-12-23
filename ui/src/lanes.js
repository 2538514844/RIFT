// Track order is stored separately from clips. Video and titles run back to front.
// An absent layout keeps the compact legacy rows until the user manages tracks.
const LaneModel=(()=>{
 const ids={
  video:Array.from({length:12},(_,i)=>i?'ov'+(i+1):'ov'),
  audio:Array.from({length:16},(_,i)=>'a'+(i+1)),
  text:Array.from({length:8},(_,i)=>i?'t'+(i+1):'t')
 };
 const labels={v:'画面',t:'文字',fx:'运镜',ov:'叠画',a:'练习音乐',m:'标记',rhythm:'音乐卡点'};
 const titles={video:'画面',audio:'音乐',text:'文字'};
 const kinds=new Map();
 for(const [kind,list] of Object.entries(ids))for(const [i,lane] of list.entries()){
  kinds.set(lane,kind);labels[lane]??=titles[kind]+' '+(i+1)
 }
 const kind=lane=>kinds.get(lane);
 const isAudio=lane=>kind(lane)==='audio',isOverlay=lane=>kind(lane)==='video',isTitle=lane=>kind(lane)==='text';
 const compatible=(from,to)=>from===to||kind(from)!==undefined&&kind(from)===kind(to);
 const legacy={video:['ov'],audio:['a1','a2'],text:['t']};
 const list=(doc,type)=>(doc.lanes||legacy)[type];
 const exists=(doc,id)=>!!kind(id)&&list(doc,kind(id)).includes(id);
 const label=(doc,id)=>doc.lanes?.names?.[id]||(doc.lanes&&id==='ov'?'画面 1':labels[id]);
 function valid(doc,modern){
  const lanes=doc.lanes;
  if(lanes===undefined)return true;
  if(!modern||!lanes||typeof lanes!=='object'||Array.isArray(lanes))return false;
  if(!Object.keys(lanes).every(k=>Object.hasOwn(ids,k)||k==='names'))return false;
  for(const [type,available] of Object.entries(ids)){
   const a=lanes[type];
   if(!Array.isArray(a)||a.length>available.length||new Set(a).size!==a.length||!a.every(id=>available.includes(id)))return false
  }
  if(!lanes.text.includes('t'))return false;
  if(lanes.names!==undefined&&(!lanes.names||typeof lanes.names!=='object'||Array.isArray(lanes.names)||
   !Object.entries(lanes.names).every(([id,name])=>exists(doc,id)&&validName(name))))return false;
  return true
 }
 const validName=s=>typeof s==='string'&&s.trim().length>0&&s.length<=18&&!/[<>\u0000-\u001f]/.test(s);
 function visible(doc,withMedia,withAudio){
  if(doc.lanes)return doc.lanes;
  const audio=doc.parts?.some(p=>isAudio(p.lane))||doc.lock.a2!==undefined||doc.hide.a2!==undefined;
  const overlays=doc.parts?.some(p=>isOverlay(p.lane))||doc.lock.ov!==undefined||doc.hide.ov!==undefined;
  return {video:withMedia||overlays||audio||doc.practice===false?['ov']:[],
   audio:audio?['a1','a2']:withAudio||doc.practice===false||doc.lock.a1!==undefined||doc.hide.a1!==undefined?['a1']:[],text:['t']}
 }
 function change(doc,layout,action,value,version,name){
  const id=action==='add'?(Object.hasOwn(ids,value)&&ids[value].find(l=>!layout[value].includes(l))):value;
  const type=kind(id);
  if(!type)return {error:'已达到该类轨道上限或轨道无效'};
  const lanes={...layout,[type]:layout[type].slice(),names:{...layout.names}};
  const group=lanes[type],index=group.indexOf(id);
  const next={...doc,schema:version,lanes};
  if(action==='add')group.push(id);
  else if(index<0)return {error:'找不到这条轨道'};
  else if(doc.lock[id])return {error:'请先解锁这条轨道'};
  else if(action==='remove'){
   if(id==='t'||doc.parts?.some(p=>p.lane===id))return {error:'只能移除空的附加轨道'};
   group.splice(index,1);delete lanes.names[id];
   for(const key of ['hide','lock']){next[key]={...doc[key]};delete next[key][id]}
  }else if(action==='up'||action==='down'){
   const dest=index+(type==='audio'?-1:1)*(action==='up'?1:-1);
   if(!group[dest]||doc.lock[group[dest]])return {error:'相邻轨道已锁定或已到边界'};
   [group[index],group[dest]]=[group[dest],group[index]]
  }else if(action==='rename'){
   if(!validName(name))return {error:'轨道名需 1 到 18 个字符，不含尖括号'};
   if(name.trim()===label(doc,id))return {doc,id};
   lanes.names[id]=name.trim()
  }else return {error:'无法进行这项轨道操作'};
  if([...doc.clips,...(doc.parts||[])].some(c=>c.typography?.subject&&c.typography.subject!=='v'&&!exists(next,c.typography.subject)))return {error:'请先解除文字的环绕绑定'};
  if([...doc.clips,...(doc.parts||[])].some(c=>[c.mix,c.titleMix].some(m=>m?.matte&&m.matte.lane!=='v'&&!exists(next,m.matte.lane))))return {error:'请先解除该轨的遮罩引用'};
  if(doc.stack){
   const all=['v',...lanes.video,...lanes.text];
   const stack=doc.stack.filter(k=>all.includes(k));
   for(const k of all)if(!stack.includes(k))stack.push(k);
   if(type!=='audio'&&(action==='up'||action==='down')){
    const peer=layout[type][group.indexOf(id)],a=stack.indexOf(id),b=stack.indexOf(peer);
    [stack[a],stack[b]]=[stack[b],stack[a]]
   }
   next.stack=stack
  }
  return {doc:next,id}
 }
 return {kind,labels,titles,ids,list,label,compatible,isAudio,isOverlay,isTitle,valid,visible,exists,change}
})();
if(typeof module!=='undefined')module.exports=LaneModel;
