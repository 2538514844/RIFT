// Short accents use the same effects and local frame clock as the full inspector.
const SubjectCurves=(()=>{
 const fx=typeof module==='undefined'?SceneFX:require('./scene-fx.js');
 const curves=typeof module==='undefined'?Curves:require('./curves.js');
 const looks={
  outer:{name:'发光',axis:'amount',peak:95,rise:4,fall:10},
  outline:{name:'描边',axis:'width',peak:8,rise:3,fall:8},
  fill:{name:'闪色',axis:'amount',peak:65,rise:2,fall:5},
  inner:{name:'内发光',axis:'amount',peak:85,rise:4,fall:10}
 };
 const supports=e=>!!e&&Object.hasOwn(looks,e.kind);
 const inside=(t,d)=>Number.isInteger(t)&&Number.isInteger(d)&&t>=0&&t<d;
 const schema='rift-subject-look/1';
 function pulse(kind,at,d,e){
  if(!Object.hasOwn(looks,kind)||!inside(at,d))throw Error('请把播放头移入主体片段');
  const {axis,peak,rise,fall}=looks[kind];
  const next=e?structuredClone(e):fx.create(kind);
  if(!e&&kind==='fill')next.params.color='#ffffff';
  const offset=next.offset||0,points=next.keys[axis]||[],t=at+offset;
  if(points.some(p=>p[0]===t))throw Error('这里已有关键帧，拖动它或换一帧卡点');
  // Neighbouring accents keep their points, interpolation and handles.
  const left=Math.max(offset,t-rise,(points.findLast(p=>p[0]<t)?.[0]??-Infinity)+1);
  const right=Math.min(offset+d-1,t+fall,(points.find(p=>p[0]>t)?.[0]??Infinity)-1);
  if(left<t)points.push([left,0,{mode:'smooth'}]);
  points.push([t,peak,{mode:'smooth'}]);
  if(right>t)points.push([right,0,{mode:'smooth'}]);
  next.keys[axis]=points.sort((a,b)=>a[0]-b[0]);
  if(!fx.validEffect(next))throw Error('卡点超出特效范围，请检查关键帧数量');
  return next
 }
 function move(e,k,i,dt,dv,d){
  const {min,max}=fx.specs[e.kind].params[k],offset=e.offset||0;
  const points=e.keys[k],t=points[i][0]-offset;
  if(!inside(t,d))throw Error('关键帧已在片段外');
  // Trimming can leave neighbours on either side outside the visible clip.
  const local=points.map(([time,...rest])=>[time-offset,...rest]);
  const moved=curves.move(local,[i],Math.max(-t,Math.min(d-1-t,dt)),dv,d,min,max);
  const result=points.slice();
  result[i]=[moved[i][0]+offset,...moved[i].slice(1)];
  return {...e,keys:{...e.keys,[k]:result}}
 }
 // Presets carry only enabled effect data. Frame zero is the saved playhead.
 function valid(item){
  return item?.schema===schema&&Object.keys(item).length===3&&
   typeof item.name==='string'&&item.name.trim().length>0&&item.name.length<=28&&
   Array.isArray(item.effects)&&item.effects.length>0&&item.effects.length<=24&&
   item.effects.every(e=>supports(e)&&e.enabled&&fx.validEffect(e))
 }
 function align(e,delta){
  const next=structuredClone(e),offset=(next.offset||0)+delta;
  if(offset)next.offset=offset;else delete next.offset;
  return next
 }
 function capture(list,at,d,name){
  if(!inside(at,d))throw Error('请把播放头移到要对齐的那一帧');
  const effects=list.filter(e=>supports(e)&&e.enabled).map(e=>align(e,at));
  const item={schema,name,effects};
  if(!valid(item))throw Error('请先启用主体效果，并检查名称和时间范围');
  return item
 }
 function apply(list,item,at,d){
  if(!valid(item)||!inside(at,d))throw Error('请检查预设或把播放头移入主体片段');
  if(list.length+item.effects.length>24)throw Error('每层最多 24 个特效，请先移除不用的特效');
  const added=item.effects.map(e=>align(e,-at));
  if(!added.every(fx.validEffect))throw Error('预设超出时间范围');
  return list.concat(added)
 }
 return {looks,supports,pulse,move,schema,valid,capture,apply}
})();
if(typeof module!=='undefined')module.exports=SubjectCurves;
