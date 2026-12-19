// Only curve coordinates and interpolation data enter the local library.
const CurvePresets=(()=>{
 const key='rift.curves/1';
 let clipboard,items=[];
 function valid(item){
  return item?.schema==='rift-curve/1'&&['axis','segment'].includes(item.scope)&&
   typeof item.axis==='string'&&Object.hasOwn(PARAMS,item.axis)&&['linear','smooth'].includes(item.ease)&&
   Number.isInteger(item.d)&&item.d>=3&&item.d<=18000&&validCurve(item.axis,item.points,item.d)&&
   item.points.length>0&&(item.scope==='axis'||item.points.length===2)&&
   typeof item.name==='string'&&item.name.length<=28
 }
 function bind(){
  try{
   const stored=JSON.parse(localStorage.getItem(key));
   if(Array.isArray(stored))items=stored.slice(0,40).filter(valid)
  }catch{}
  const capture=()=>{
   const c=sel(),scope=$('curveScope').value,points=c.keys[prop],i=CurveUI.active().segment;
   if(!points?.length||scope==='segment'&&i<0)return tell('请先添加关键帧，单段曲线需要两个点');
   return {schema:'rift-curve/1',scope,axis:prop,ease:c.ease,d:c.d,name:PARAMS[prop][0]+' · '+(scope==='axis'?'整条':'单段'),
    points:structuredClone(scope==='axis'?points:points.slice(i,i+2))}
  };
  const paste=item=>{
   if(!valid(item))return tell('请先复制曲线');
   const c=sel(),points=structuredClone(c.keys[prop]||[]);
   const [,lo,hi]=PARAMS[prop],q=structuredClone(item.points);
   if(item.scope==='axis'){
    if(item.axis!==prop)return tell('整条曲线请粘贴到相同属性，跨属性可复制单段');
    for(const p of q){
     p[0]=Math.round(p[0]*(c.d-1)/(item.d-1));
     if(!p[2]?.mode&&item.ease!==c.ease)(p[2]??={}).mode=item.ease
    }
    if(!validCurve(prop,q,c.d))return tell('片段太短，缩放时间后会有点重叠');
    return CurveUI.commit(q)
   }
   const i=CurveUI.active().segment;
   if(i<0)return tell('请先选择两个点之间的曲线');
   const a=points[i],b=points[i+1],mode=q[0][2]?.mode||item.ease;
   if(mode==='bezier'){
    const [,l,h]=PARAMS[item.axis],orig=Curves.controls(q[0],q[1],item.ease,l,h);
    const dt=(b[0]-a[0])/(q[1][0]-q[0][0]),dv=q[1][1]-q[0][1];
    const factor=dv?(b[1]-a[1])/dv:(hi-lo)/(h-l);
    const mapped=orig.map(([x,y])=>[a[0]+(x-q[0][0])*dt,clamp(a[1]+(y-q[0][1])*factor,lo,hi)]);
    Curves.assign(a,b,mapped)
   }else Curves.set(points,i,mode);
   CurveUI.commit(points)
  };
  click('curveCopy',()=>{
   const item=capture();
   if(item){clipboard=item;tell('已复制'+item.name)}
  });
  click('curvePaste',()=>paste(clipboard));
  function store(next){
   items=next;
   try{localStorage.setItem(key,JSON.stringify(items));tell('曲线预设已更新')}
   catch{tell('无法写入本机存储，预设仅本次可用')}
  }
  function show(){
   dialog('曲线预设','<div class="row lane-name"><input id="curveName" aria-label="预设名" placeholder="输入名称" maxlength="28"><button class="subbtn" id="curveSave">保存当前</button></div>'+
    '<p>保存范围取决于面板的「单段 / 整条」。整条曲线按片长缩放，覆盖当前属性。</p>'+
    items.map((item,i)=>'<div class="row curve-item"><button data-curve="'+i+'">'+esc(item.name)+'</button><span class="dim">'+PARAMS[item.axis][0]+' · '+(item.scope==='axis'?'整条':'单段')+'</span><button aria-label="删除预设" data-forget="'+i+'">'+ico('Trash2')+'</button></div>').join(''));
   click('curveSave',()=>{
    const item=capture();if(!item)return;
    item.name=$('curveName').value.trim()||item.name;
    const rest=items.filter(v=>v.name!==item.name);
    if(rest.length>=40)return tell('已经有 40 个预设，请先删除一个');
    store([item,...rest]);closeDlg()
   });
   all('[data-curve]').forEach(el=>el.onclick=()=>{closeDlg();paste(items[el.dataset.curve])});
   all('[data-forget]').forEach(el=>el.onclick=()=>{store(items.filter((_,i)=>i!==+el.dataset.forget));show()})
  }
  click('curveLibrary',show)
 }
 return {bind}
})();
