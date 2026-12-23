// Controls edit an immutable draft. Coordinates are measured in the
// reference camera, even while the user inspects another source frame.
const CardEditor=(()=>{
 const S=Anchor25.spatial,D=S.card;
 const axes=['X','Y','Z'],tones=['#ff8080','#69e8b0','#73bfff'];
 const angleKeys=['spPitch','spYaw','spAngle'];
 const tools=['spPlace','spRotate','spPivot'];
 const decimals=n=>Number(n.toFixed(5));
 const number=(id,name,min,max,step,axis='')=>'<label class="cardField '+axis+'">'+name+
  '<input id="'+id+'" type="number" min="'+min+'" max="'+max+'" step="'+step+'"></label>';
 const button=(id,text)=>'<button class="subbtn" type="button" id="'+id+'">'+text+'</button>';
 function panel(p){
  const spin=p.camera.model==='rotation';
  const group=(title,suffix,controls)=>'<div class="cardGroup"><div class="cardHeading"><strong>'+title+
   '</strong>'+suffix+'</div><div class="cardValues">'+controls+'</div></div>';
  return '<aside id="spTransform">'+(p.facing?'<label id="spLegacy"><input id="spFacing" type="checkbox" checked>沿用旧版随镜头转向</label>':'')+
   '<fieldset id="spFixed">'+
   group('位置','<span>参考相机坐标</span>',number('spX','X',-10000,10000,.01,'axisX')+
    number('spY','Y',-10000,10000,.01,'axisY')+number('spZ','Z',.05,50,.01,'axisZ'))+
   (spin?'<div class="cardRay">纯转动镜头，深度固定为 1</div>':
    '<div class="cardRay" title="只调参考射线上的距离，保留参考帧中心与大小">'+number('spDepth','沿视线',.05,50,.01)+
    button('spPickZ','取参照深度')+'</div>')+
   group('旋转 °',button('spSuggest','建议朝向')+button('spZero','归零'),
    axes.map((v,i)=>number(angleKeys[i],v,-360,360,1,'axis'+v)).join(''))+
   group('缩放 %','<label><input type="checkbox" id="spLockRatio">锁定比例</label>',
    number('spWidth','宽',.01,100000,.5)+number('spSize','高',.01,100000,.5))+
   group('旋转中心 %',button('spCenter','居中'),number('spPivotX','横向',-10000,10000,1)+
    number('spPivotY','纵向',-10000,10000,1))+
   '</fieldset><div class="cardFoot">X 向右，Y 向下，Z 向远处。<br>以参考帧为准，位置和朝向整段固定。</div></aside>'
 }
 function toolsHTML(){
  return tools.map((id,i)=>button(id,['移动','旋转','旋转中心'][i])).join('')+
   '<label><input id="spHandles" type="checkbox" checked>操作轴</label>'
 }
 function controls(original,draw,nativeHeight){
  let p=D.fixed(original),mode=0,handles=[],selected=-1;
  const spin=p.camera.model==='rotation';
  // One reference unit is the unscaled layer at Z=1. Reopening, changing
  // Z or reusing a camera must not redefine the 100% size.
  const base=nativeHeight/p.camera.frames[p.camera.reference-p.camera.source.start].f;
  const legacy=()=>!!$('spFacing')?.checked;
  const invalid=new Set();
  const current=()=>legacy()?original:invalid.size?null:p;
  const numbers=() => {
   const [x,y,z]=D.position(p),c=p.card,h=100*D.worldHeight(p)/base;
   return {spX:x,spY:y,spZ:z,spDepth:z,spPitch:c.pitch,spYaw:c.yaw,spAngle:p.angle,
    spWidth:h*c.wide,spSize:h,spPivotX:c.pivot[0]*100,spPivotY:c.pivot[1]*100}
  };
  function sync(except){
   for(const [id,value] of Object.entries(numbers())){
    const el=$(id);
    if(el&&id!==except&&!invalid.has(id))el.value=decimals(value)
   }
   $('spLockRatio').checked=p.card.lock;
   $('spFixed').disabled=legacy();
   $('spZ').disabled=spin;
   for(const [i,id] of tools.entries()){
    const el=$(id);
    el.disabled=legacy();el.setAttribute('aria-pressed',String(i===mode&&!legacy()))
   }
  }
  function update(next,except,reset=[]){
   if(!next||next.depth<.05||next.depth>50||!Number.isFinite(next.height)||next.height<1e-5||
    next.height>1e6||next.card.wide<.0001||next.card.wide>10000||next.center.some(x=>!Number.isFinite(x)||Math.abs(x)>=1e6))return false;
   for(const id of reset){
    invalid.delete(id);$(id).removeAttribute('aria-invalid')
   }
   p=next;sync(except);return true
  }
  function change(id,v){
   const c=p.card,axis=['spX','spY','spZ'].indexOf(id);
   if(axis>=0){
    const xyz=D.position(p);xyz[axis]=v;
    return D.place(p,xyz)
   }
   if(id==='spDepth')return {...p,depth:v};
   if(id==='spPitch')return {...p,card:{...c,pitch:v}};
   if(id==='spYaw')return {...p,card:{...c,yaw:v}};
   if(id==='spAngle')return {...p,angle:v};
   if(id==='spPivotX'||id==='spPivotY'){
    const uv=c.pivot.slice();uv[id==='spPivotX'?0:1]=v/100;
    return D.pivot(p,uv)
   }
   const {spWidth:w,spSize:h}=numbers();
   const height=id==='spSize'?v:c.lock?h*v/w:h;
   const width=id==='spWidth'?v:c.lock?w*v/h:w;
   return {...p,height:p.height*height/h,card:{...c,wide:width/height}}
  }
  for(const el of $('spFixed').querySelectorAll('input[type=number]'))el.oninput=()=>{
   const v=el.valueAsNumber;
   invalid.delete(el.id);
   if(!(v>=Number(el.min)&&v<=Number(el.max))||!update(change(el.id,v),el.id))invalid.add(el.id);
   el.setAttribute('aria-invalid',String(invalid.has(el.id)));draw()
  };
  $('spLockRatio').oninput=()=>{update({...p,card:{...p.card,lock:$('spLockRatio').checked}});draw()};
  if($('spFacing'))$('spFacing').oninput=()=>{sync();draw()};
  $('spHandles').oninput=draw;
  for(const [i,id] of tools.entries())click(id,()=>{mode=i;$('spHandles').checked=true;sync();draw()});
  click('spCenter',()=>{
   if(!update(D.pivot(p,[.5,.5]),null,['spPivotX','spPivotY']))return tell('旋转中心已超出当前深度范围');
   draw()
  });
  click('spZero',()=>{update({...p,angle:0,card:{...p.card,yaw:0,pitch:0}},null,angleKeys);draw()});
  click('spSuggest',()=>{
   const suggestion=D.suggest(p);
   if(!suggestion)return tell('未找到可见的参考方向');
   update({...p,card:{...p.card,...suggestion}},null,angleKeys.slice(0,2));draw()
  });
  sync();
  function hint(){
   if(legacy())return '旧版整段正对镜头。取消勾选可改为固定朝向。';
   if(mode===1)return '拖动彩色圆环旋转。按住 Shift 以 5° 为步长。';
   if(mode===2)return '在字面上拖动旋转中心，字面位置不变。';
   return '点击空处摆放，拖动彩色轴移动。右键平移，滚轮缩放。'
  }
  const plus=(a,b,k=1)=>a.map((v,i)=>v+b[i]*k);
  const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0);
  const unit=a=>a.map(v=>v/(Math.hypot(...a)||1));
  const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
  const axisVectors=[[1,0,0],[0,1,0],[0,0,1]];
  function paint(ctx,n,view,zoom){
   handles=[];
   if(legacy()||!$('spHandles').checked||invalid.size)return;
   const o=D.position(p),s=D.screen(p,n,o),cam=D.cameraPoint(p,n,o);
   if(!s)return;
   const C=S.correction,lens=C.at(p.lensFix,n),local=C.at(p.fix,n);
   const shared=C.affine(lens,C.middle(p.camera.source));
   const single=C.affine(local,C.point(shared,s));
   const show=pt=>view(C.point(single,C.point(shared,pt)));
   const origin=show(s),f=p.camera.frames[n-p.camera.source.start].f,k=cam[2]/(zoom*f);
   const point=q=>{const pt=D.screen(p,n,q);return pt&&show(pt)};
   const stroke=(points,color,width)=>{
    ctx.beginPath();points.forEach((q,i)=>i?ctx.lineTo(...q):ctx.moveTo(...q));
    ctx.strokeStyle='#030b17b8';ctx.lineWidth=width+2;ctx.stroke();
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()
   };
   function circle(xy,r,col){
    ctx.beginPath();ctx.arc(...xy,r,0,2*Math.PI);
    ctx.fillStyle=col;ctx.fill();ctx.strokeStyle='#08111d';ctx.lineWidth=1.5;ctx.stroke()
   }
   ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
   const vectors=mode===0?axisVectors:D.axes(p).rings;
   for(let i=0;i<3&&mode!==2;i++){
    if(!mode&&spin&&i===2)continue;
    const axis=vectors[i],tone=tones[i],width=i===selected?4:2.4;
    let label;
    if(mode===0){
     // Use the projection of a world axis. End-on handles use a diagonal
     // depth control so Z is still reachable at the optical centre.
     const delta=plus(point(plus(o,axis,k))||origin,origin,-1);
     const len=Math.hypot(...delta),fallback=len<.08;
     let dir=fallback?unit([-.82,.7]):unit(delta);
     const conflict=handles.some(h=>Math.abs(dot(h.dir,dir))>.976);
     if(conflict){
      // Pick the clearest free direction when two axes project onto one line.
      const choices=Array.from({length:16},(_,j)=>[Math.cos(j*Math.PI/8),Math.sin(j*Math.PI/8)]);
      const score=v=>Math.max(...handles.map(h=>Math.abs(dot(v,h.dir))))-.05*dot(v,dir);
      dir=choices.reduce((a,b)=>score(a)<=score(b)?a:b)
     }
     const tip=plus(origin,dir,86),base=plus(origin,dir,71),normal=[-dir[1],dir[0]];
     stroke([origin,tip],tone,width);
     ctx.beginPath();ctx.moveTo(...tip);ctx.lineTo(...plus(base,normal,5));ctx.lineTo(...plus(base,normal,-5));
     ctx.closePath();ctx.fillStyle=tone;ctx.fill();
     label=plus(origin,dir,100);
     handles.push({i,dir,k:k/(fallback||conflict?1:len),path:[plus(origin,dir,12),label]})
    }else{
     // Right-handed ring in its actual 3D plane, sampled in screen space.
     const x=unit(cross(axis,Math.abs(axis[2])<.8?[0,0,1]:[0,1,0])),y=cross(axis,x);
     const radius=Math.min((59+i*10)*k,cam[2]*.65),path=[];
     for(let j=0;j<=96;j++){
      const a=j*Math.PI/48;
      path.push(point(plus(plus(o,x,radius*Math.cos(a)),y,radius*Math.sin(a))))
     }
     if(path.some(pt=>!pt))continue;
     stroke(path,tone,width);
     const far=path.reduce((a,b)=>Math.hypot(...plus(a,origin,-1))>=Math.hypot(...plus(b,origin,-1))?a:b);
     handles.push({i,path,far})
    }
    if(label)handles.at(-1).label=label
   }
   // A ring seen edge-on can end exactly underneath another ring. Put
   // labels outside the entire set, with a short leader to their own axis.
   if(mode===1&&handles.length){
    const reach=Math.max(...handles.map(h=>Math.hypot(...plus(h.far,origin,-1))))+18;
    const labels=[];
    for(const h of handles){
     const dir=unit(plus(h.far,origin,-1)),a=Math.atan2(dir[1],dir[0]);
     for(const k of [0,1,-1,2,-2]){
      const t=a+k*.32;
      h.label=plus(origin,[Math.cos(t),Math.sin(t)],reach);
      if(labels.every(q=>Math.hypot(...plus(q,h.label,-1))>24))break
     }
     labels.push(h.label);
     stroke([h.far,h.label],tones[h.i],1.5)
    }
   }
   for(const {label,i} of handles){
    circle(label,10,tones[i]);ctx.fillStyle='#0c151c';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.font='bold 13px sans-serif';ctx.fillText(axes[i],label[0],label[1]+.5)
   }
   circle(origin,7,'#ffffff');circle(origin,3,'#0a202a');ctx.restore()
  }
  function begin(xy,pose){
   if(legacy()||invalid.size)return;
   if(mode===2&&pose)return {kind:'pivot',pose,start:p};
   let best=10,out;
   const label=handles.find(h=>h.far&&Math.hypot(...plus(xy,h.label,-1))<=12);
   if($('spHandles').checked)for(const h of handles){
    if(label&&label!==h)continue;
    for(let j=1;j<h.path.length;j++){
     const a=h.path[j-1],ab=plus(h.path[j],a,-1),v=plus(label?label.far:xy,a,-1);
     const f=clamp(dot(v,ab)/(dot(ab,ab)||1),0,1),d=Math.hypot(...plus(v,ab,-f));
     if(d>=best)continue;
     best=d;out={kind:mode?'rotate':'axis',h,start:p,xy,tangent:unit(ab),length:Math.hypot(...ab)}
    }
   }
   if(out)selected=out.h.i;
   return out||(!mode?{kind:'free'}:null)
  }
  function move(a,xy,native,n,shift){
   if(a.kind==='free'){
    const b=S.move({mode:'pin',air:p},n,native);
    if(b)update(b.air)
   }else if(a.kind==='pivot'){
    const uv=Anchor25.uv(a.pose.matrix,native);
    if(uv.every(v=>Number.isFinite(v)&&Math.abs(v)<=100))update(D.pivot(a.start,uv))
   }else{
    const i=a.h.i,delta=plus(xy,a.xy,-1);
    if(a.kind==='axis'){
     const xyz=D.position(a.start);
     xyz[i]+=dot(delta,a.h.dir)*a.h.k*(shift?.1:1);
     update(D.place(a.start,xyz))
    }else{
     const start=[a.start.card.pitch,a.start.card.yaw,a.start.angle][i];
     const deg=dot(delta,a.tangent)*3.75/Math.max(2,a.length);
     const v=shift?Math.round((start+deg)/5)*5:start+deg;
     update(change(angleKeys[i],v>360||v< -360?v%360:v))
    }
   }
  }
  return {current,hint,paint,begin,move,clear(){handles=[]},drop(){selected=-1},legacy}
 }
 return {panel,toolsHTML,controls}
})();
