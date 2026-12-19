// Declarative layer settings. No frame buffers or host objects in the project.
const SceneFX=(()=>{
 const lanes=typeof module!=='undefined'?require('./lanes.js'):LaneModel;
 const curves=typeof module!=='undefined'?require('./curves.js'):Curves;
 const num=(label,min,max,value,unit='',step=.1)=>({label,min,max,value,unit,step});
 const color=(label,value)=>({label,value,color:true});
 const amount=(value=100)=>num('强度',0,100,value,'%');
 const specs={
  grade:{name:'基础调色',params:{
   brightness:num('亮度',0,300,100,'%'),contrast:num('对比度',0,300,100,'%'),
   saturation:num('饱和度',0,400,100,'%'),hue:num('色相',-180,180,0,'°'),
   tint:color('染色','#ffc384'),mix:num('染色量',0,100,0,'%')}},
  fill:{name:'纯色覆盖',params:{color:color('颜色','#000000'),amount:amount()}},
  bars:{name:'上下左右黑框',params:{top:num('上边',0,100,12,'%'),bottom:num('下边',0,100,12,'%'),
   left:num('左边',0,100,0,'%'),right:num('右边',0,100,0,'%'),color:color('框色','#000000'),amount:amount()}},
  outline:{name:'主体描边',params:{width:num('宽度',0,96,6,'px'),color:color('颜色','#ffffff'),amount:amount()}},
  outer:{name:'外发光',params:{radius:num('半径',0,180,24,'px'),color:color('光色','#54ffd0'),amount:amount(90)}},
  inner:{name:'内发光',params:{radius:num('半径',0,180,15,'px'),color:color('光色','#ffe6ab'),amount:amount(85)}}
 };
 const blends={'source-over':'正常',overlay:'叠加',screen:'滤色',multiply:'正片叠底',lighter:'相加',difference:'差值','soft-light':'柔光','hard-light':'强光',darken:'变暗',lighten:'变亮'};
 const mattes={alpha:'透明度',alphaInv:'反向透明度',luma:'亮度',lumaInv:'反向亮度'};
 const order=doc=>doc.stack||['v',...lanes.list(doc,'video'),...lanes.list(doc,'text')];
 const field=lane=>lanes.isTitle(lane)?'titleMix':'mix';
 const read=p=>p.source[field(p.lane)]||{effects:[]};
 const record=o=>!!o&&typeof o==='object'&&!Array.isArray(o);
 const only=(o,keys)=>record(o)&&Object.keys(o).every(k=>keys.includes(k));
 const good=(spec,v)=>spec.color?typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v):Number.isFinite(v)&&v>=spec.min&&v<=spec.max;
 const defaults=kind=>Object.fromEntries(Object.entries(specs[kind].params).map(([k,p])=>[k,p.value]));
 const create=kind=>({kind,enabled:true,params:defaults(kind),keys:{}});
 function validEffect(e){
  if(!only(e,['kind','enabled','params','keys','offset'])||typeof e.kind!=='string'||!Object.hasOwn(specs,e.kind)||
   typeof e.enabled!=='boolean'||e.offset!==undefined&&(!Number.isInteger(e.offset)||Math.abs(e.offset)>54000))return false;
  const schema=specs[e.kind].params,fields=Object.keys(schema);
  if(!only(e.params,fields)||!only(e.keys,fields)||!fields.every(k=>good(schema[k],e.params[k])))return false;
  return Object.entries(e.keys).every(([k,points])=>{
   const s=schema[k];
   return Array.isArray(points)&&points.length<=5000&&points.every((p,i)=>Array.isArray(p)&&Number.isInteger(p[0])&&
    Math.abs(p[0])<=72000&&(!i||p[0]>points[i-1][0])&&good(s,p[1])&&curves.valid(p,s.color?255:s.max-s.min))
  })
 }
 function validMix(m,lane,doc){
  if(!only(m,['effects','blend','matte','opacity'])||!Array.isArray(m.effects)||m.effects.length>24||!m.effects.every(validEffect))return false;
  if(m.blend!==undefined&&(typeof m.blend!=='string'||!Object.hasOwn(blends,m.blend)))return false;
  if(m.opacity!==undefined&&(!Number.isFinite(m.opacity)||m.opacity<0||m.opacity>100))return false;
  const a=m.matte;
  return a===undefined||only(a,['lane','mode','only'])&&typeof a.only==='boolean'&&order(doc).includes(a.lane)&&a.lane!==lane&&
   typeof a.mode==='string'&&Object.hasOwn(mattes,a.mode)
 }
 function validSource(c,doc){
  if(c.mix===undefined&&c.titleMix===undefined&&c.adjustment===undefined)return true;
  if(doc.schema!=='rift-ui/0.6-edit')return false;
  if(c.adjustment!==undefined&&(c.adjustment!==true||!c.mix||!lanes.isOverlay(c.lane)||
   ['asset','mask','box','pose','sourceIn','gain','time','title','inheritMotion'].some(k=>c[k]!==undefined)))return false;
  if(c.mix!==undefined&&((c.lane&&!lanes.isOverlay(c.lane))||!validMix(c.mix,c.lane||'v',doc)))return false;
  if(c.titleMix!==undefined&&(!c.title||c.lane&&!lanes.isTitle(c.lane)||!validMix(c.titleMix,c.lane||'t',doc)))return false;
  return true
 }
 function validStack(doc){
  if(doc.stack===undefined)return true;
  const expected=['v',...lanes.list(doc,'video'),...lanes.list(doc,'text')];
  return doc.schema==='rift-ui/0.6-edit'&&Array.isArray(doc.stack)&&doc.stack.length===expected.length&&
   expected.every(id=>doc.stack.includes(id))
 }
 function shift(c,left){
  if(!left)return c;
  const out={...c};
  for(const name of ['mix','titleMix']){
   const m=c[name];
   if(m)out[name]={...m,effects:m.effects.map(e=>({...e,offset:Math.max(-54000,Math.min(54000,(e.offset||0)+left))}))}
  }
  return out
 }
 function at(e,k,local){
  const s=specs[e.kind].params[k],points=e.keys[k],t=local+(e.offset||0);
  if(!points?.length)return e.params[k];
  if(!s.color){
   const v=curves.sample(points,t,'linear',e.params[k],s.min,s.max);
   return s.step===1?Math.round(v):v
  }
  return '#'+[1,3,5].map(i=>{
   const data=points.map(([t,v,...m])=>[t,parseInt(v.slice(i,i+2),16),...m]);
   return Math.round(curves.sample(data,t,'linear',0,0,255)).toString(16).padStart(2,'0')
  }).join('')
 }
 function values(e,frame){return Object.fromEntries(Object.keys(e.params).map(k=>[k,at(e,k,frame)]))}
 function put(e,k,local,value,operation='value',mode){
  const spec=specs[e.kind]?.params[k];
  if(!spec||!good(spec,value)||!Number.isInteger(local))throw Error('特效参数超出范围');
  const next=structuredClone(e),t=local+(e.offset||0),points=next.keys[k]||[];
  const p=points.find(p=>p[0]===t);
  if(operation==='key'&&p)next.keys[k]=points.filter(q=>q!==p);
  else if(operation==='key'||points.length){
   if(!p&&points.length>=5000)throw Error('单一参数不能超过 5000 个关键帧');
   const point=p||[t,value];point[1]=value;
   if(mode)(point[2]??={}).mode=mode;
   if(!p)points.push(point);
   next.keys[k]=points.sort((a,b)=>a[0]-b[0])
  }else next.params[k]=value;
  if(!next.keys[k]?.length){delete next.keys[k];next.params[k]=value}
  return next
 }
 function reorder(doc,id,dir){
  const stack=order(doc).slice(),i=stack.indexOf(id),j=i+dir;
  if(i<0||!stack[j]||Math.abs(dir)!==1||doc.lock[id]||doc.lock[stack[j]])return {error:'相邻图层已锁定或已到边界'};
  [stack[i],stack[j]]=[stack[j],stack[i]];
  return {doc:{...doc,schema:'rift-ui/0.6-edit',stack}}
 }
 return {specs,blends,mattes,order,field,read,validEffect,validMix,validSource,validStack,good,create,shift,at,values,put,reorder}
})();
if(typeof module!=='undefined')module.exports=SceneFX;
