// Interactive segmentation. Learn foreground/background colour mixtures on
// the current frame and solve a contrast-weighted binary graph cut locally.
const LocalCut=(()=>{
 const sq=x=>x*x;
 function distance(data,a,b){
  return sq(data[a]-data[b])+sq(data[a+1]-data[b+1])+sq(data[a+2]-data[b+2])
 }
 function train(data,indices,k){
  if(!indices.length)return ()=>32;
  // Farthest-first seeding followed by hard EM for diagonal Gaussian mixtures.
  const centroids=[],n=indices.length,nearest=new Float64Array(n).fill(Infinity);
  const component=new Uint8Array(n);
  let seed=indices[n>>1];
  while(centroids.length<k){
   centroids.push([data[seed],data[seed+1],data[seed+2]]);
   let max=0,far=seed;
   for(let j=0;j<n;j++){
    const d=nearest[j]=Math.min(nearest[j],distance(data,seed,indices[j]));
    if(d>max){max=d;far=indices[j]}
   }
   if(max<160)break;seed=far
  }
  let sums;
  for(let iter=0;iter<6;iter++){
   sums=centroids.map(()=>new Float64Array(7));
   for(let j=0;j<n;j++){
    const i=indices[j];let best=Infinity;
    for(let b=0;b<centroids.length;b++){
     const c=centroids[b],v=sq(data[i]-c[0])+sq(data[i+1]-c[1])+sq(data[i+2]-c[2]);
     if(v<best){best=v;component[j]=b}
    }
    const s=sums[component[j]];s[6]++;
    for(let a=0;a<3;a++){s[a]+=data[i+a];s[a+3]+=sq(data[i+a])}
   }
   sums.forEach((s,j)=>{if(s[6])for(let a=0;a<3;a++)centroids[j][a]=s[a]/s[6]})
  }
  const models=[];
  sums.forEach((s,j)=>{
   if(!s[6])return;
   const c=centroids[j],inv=[0,1,2].map(a=>.5/(144+Math.max(0,s[a+3]/s[6]-sq(c[a]))));
   models.push({c,inv,cost:Math.min(1.5,-.22*Math.log(s[6]/n))})
  });
  return i=>{
   let cost=40;
   for(const {c,inv,cost:base} of models){
    const v=base+sq(data[i]-c[0])*inv[0]+sq(data[i+1]-c[1])*inv[1]+sq(data[i+2]-c[2])*inv[2];
    if(v<cost)cost=v
   }
   return cost
  }
 }
 // Sparse residual network. Level paths use an explicit stack so a long,
 // narrow object cannot exhaust the JS call stack.
 function graph(n){
  const source=n,sink=n+1,head=new Int32Array(n+2).fill(-1),to=new Int32Array(n*6);
  const next=new Int32Array(n*6),cap=new Int32Array(n*6);
  let m=0;
  function edge(a,b,f,r=0){
   to[m]=b;next[m]=head[a];head[a]=m;cap[m++]=f;
   to[m]=a;next[m]=head[b];head[b]=m;cap[m++]=r
  }
  const level=new Int32Array(n+2),cur=new Int32Array(n+2),queue=new Int32Array(n+2);
  function bfs(){
   level.fill(-1);level[source]=0;queue[0]=source;
   let end=1;
   for(let i=0;i<end;i++){
    const a=queue[i];
    for(let e=head[a];e>=0;e=next[e]){
     const b=to[e];
     if(cap[e]&&level[b]<0){level[b]=level[a]+1;queue[end++]=b}
    }
   }
   return level[sink]>=0
  }
  function solve(){
   const path=new Int32Array(n+2),limit=new Int32Array(n+2);limit[0]=1e8;
   while(bfs()){
    cur.set(head);
    let at=source,d=0;
    for(;;){
     if(at===sink){
      const flow=limit[d];
      for(let j=0;j<d;j++){cap[path[j]]-=flow;cap[path[j]^1]+=flow}
      at=source;d=0;continue
     }
     let e=cur[at];
     while(e>=0&&(!cap[e]||level[to[e]]!==level[at]+1))e=next[e];
     cur[at]=e;
     if(e<0){
      if(!d)break;
      level[at]=-1;at=to[path[--d]^1];continue
     }
     path[d]=e;limit[d+1]=Math.min(limit[d],cap[e]);d++;at=to[e]
    }
   }
   return level
  }
  return {edge,solve,source,sink}
 }
 const region=(w,h,selected)=>{
  const runs=[];
  for(let i=0;i<selected.length;){
   if(!selected[i]){i++;continue}
   const start=i;while(i<selected.length&&selected[i])i++;
   runs.push(start,i-start)
  }
  return {w,h,runs}
 };
 function pixels({w,h,runs}){
  const out=new Uint8Array(w*h);
  for(let i=0;i<runs.length;i+=2)out.fill(1,runs[i],runs[i]+runs[i+1]);
  return out
 }
 function fit(data,w,h,points,stroke=false){
  const n=w*h;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<4||h<4||n>262144||data.length!==n*4||!points?.length||points.length>96)throw Error('分割尺寸或点数超限');
  const seeds=new Int8Array(n),fore=[],back=[],border=[],starts=[];
  for(const [u,v,positive] of points){
   if(!(u>=0&&v>=0&&u<=1&&v<=1))throw Error('请在画面范围内选点');
   const x=Math.min(w-1,Math.floor(w*u)),y=Math.min(h-1,Math.floor(h*v));
   for(let j=Math.max(0,y-1);j<=Math.min(h-1,y+1);j++)for(let i=Math.max(0,x-1);i<=Math.min(w-1,x+1);i++){
    if(data[(j*w+i)*4+3]>16)seeds[j*w+i]=positive?1:-1
   }
  }
  for(let i=0;i<n;i++){
   const x=i%w,y=Math.floor(i/w);
   if(seeds[i]>0){fore.push(i*4);starts.push(i)}
   else if(seeds[i]<0)back.push(i*4);
   else if((x<2||y<2||x>=w-2||y>=h-2)&&data[i*4+3]>16)border.push(i*4)
  }
  if(!fore.length)throw Error('先在主体内部添加前景点');
  const fg=train(data,fore,8),bg=train(data,border,10),exclude=train(data,back,8);
  // A negative sample constrains its connected colour region. A disconnected
  // patch of identical colour can still belong to a positive subject.
  const excluded=new Uint8Array(n),work=new Int32Array(n);
  let length=0;
  function grow(i){
   if(excluded[i]||seeds[i]>0||data[i*4+3]<=16||exclude(i*4)>5)return;
   excluded[i]=1;work[length++]=i
  }
  for(const i of back)grow(i/4);
  for(let j=0;j<length;j++){
   const i=work[j],x=i%w;
   if(x)grow(i-1);if(x+1<w)grow(i+1);if(i>=w)grow(i-w);if(i+w<n)grow(i+w)
  }
  const net=graph(n);
  function pair(i,j){
   const diff=distance(data,i*4,j*4);
   const capacity=1+Math.round(115*Math.exp(-diff/850));
   net.edge(i,j,capacity,capacity)
  }
  for(let i=0;i<n;i++){
   const x=i%w,j=i*4;
   if(x)pair(i,i-1);if(i>=w)pair(i,i-w);
   const a=fg(j),b=bg(j),c=excluded[i]?exclude(j):40;
   // Unknown colours get a small foreground prior only when sufficiently
   // distinct from the learned border. Negative clicks have their own model.
   let score=Math.max(-20,Math.min(20,Math.min(b,c)-a-1));
   if(a>20&&b>12&&c>12)score=1;
   if(stroke)score=5-a;
   if(c<1&&a>c+.5)score=-22;
   if(x===0||x===w-1||i<w||i>=n-w)score-=14;
   if(data[j+3]<=16)score=-1e5;
   if(seeds[i])score=seeds[i]*1e5;
   if(score>0)net.edge(net.source,i,Math.ceil(score*3));
   else net.edge(i,net.sink,Math.max(1,Math.ceil(-score*3)))
  }
  const side=net.solve(),selected=new Uint8Array(n);
  // Only keep foreground components containing an explicit positive click.
  const queue=new Int32Array(n);let end=0;
  function visit(i){
   if(!selected[i]&&side[i]>=0){selected[i]=1;queue[end++]=i}
  }
  starts.forEach(visit);
  for(let j=0;j<end;j++){
   const i=queue[j],x=i%w;
   if(x)visit(i-1);if(x+1<w)visit(i+1);if(i>=w)visit(i-w);if(i+w<n)visit(i+w)
  }
  return region(w,h,selected)
 }
 // After a prediction a correction changes just the connected colour patch
 // under a stroke. It cannot discard the rest of the model's selection.
 function correct(data,base,points,keep){
  const {w,h}=base,a=pixels(base);
  const patch=fit(data,w,h,points.map(([x,y])=>[x,y,true]),true);
  for(let i=0;i<patch.runs.length;i+=2)a.fill(keep?1:0,patch.runs[i],patch.runs[i]+patch.runs[i+1]);
  return region(w,h,a)
 }
 // The rectangle is only a spatial prior. Estimate foreground/background
 // colour mixtures and snap a soft saliency map to the source gradients.
 function suggest(data,w,h,bounds,map){
  const n=w*h;
  if(!(Number.isInteger(w)&&Number.isInteger(h)&&w>=4&&h>=4&&n<=262144&&data.length===4*n)||
     !Array.isArray(bounds)||bounds.length!==4||!bounds.every(v=>v>=0&&v<=1)||
     map&&map.length!==320*320)throw Error('识别范围无效');
  const [l,t,r,b]=bounds.map((v,i)=>Math.round(v*(i%2?h:w))),W=r-l,H=b-t;
  if(W<8||H<8)throw Error('请框住完整主体');
  const focus=W<w||H<h;
  const fg=[],bg=[],alpha=new Float32Array(n);
  const stride=Math.max(1,Math.floor(Math.sqrt(W*H/8000)));
  const pad=Math.max(3,Math.round(Math.min(W,H)*.08));
  for(let y=Math.max(0,t-pad);y<Math.min(h,b+pad);y++)for(let x=Math.max(0,l-pad);x<Math.min(w,r+pad);x++){
   const i=y*w+x,j=i*4;
   if(data[j+3]<=16)continue;
   const u=(x+.5-l)/W,v=(y+.5-t)/H,edge=Math.min(u,v,1-u,1-v);
   if(edge<=0){if(!(i%stride))bg.push(j);continue}
   const a=alpha[i]=map?map[Math.floor(v*320)*320+Math.floor(u*320)]/255:0;
   if((x+y*3)%stride)continue;
   if(focus?edge>.19:a>.86)fg.push(j);
   else if(edge<.022||!focus&&a<.04)bg.push(j)
  }
  if(!fg.length||!map&&!focus)throw Error('未找到主体，请拖框指定范围');
  const fore=train(data,fg,16),back=train(data,bg,18),net=graph(n);
  const pair=(i,k)=>{
   const energy=1+Math.round(75*Math.exp(-distance(data,i*4,k*4)/1150));
   net.edge(i,k,energy,energy)
  };
  for(let y=t;y<b;y++)for(let x=l;x<r;x++){
   const i=y*w+x,j=i*4;
   if(x>l)pair(i,i-1);if(y>t)pair(i,i-w);
   const a=alpha[i],d=back(j)-fore(j);
   const edge=Math.min((x+.5-l)/W,(r-x-.5)/W,(y+.5-t)/H,(b-y-.5)/H);
   const color=Math.max(-8,Math.min(8,d));
   let score=focus?color*1.6+3*a+(edge>.22?1.5:edge<.02?-4:-.5):
    color*.64+(a-.5)*12;
   // Background often changes along the horizon. Compare against strips
   // immediately outside this row as well as the frame-wide colour model.
   if(focus){
    let nearest=Infinity;
    for(let s=0;s<pad;s+=2){
     if(l>s)nearest=Math.min(nearest,distance(data,j,(y*w+l-1-s)*4));
     if(r+s<w)nearest=Math.min(nearest,distance(data,j,(y*w+r+s)*4))
    }
    if(nearest<52)score=Math.min(score,-6);
    else if(nearest>680&&Number.isFinite(nearest)&&edge>.026)score+=4
   }else{
    // A soft prediction can bridge a narrow gap (e.g. between legs).
    // A smooth background continuing across that row is strong evidence.
    const left=y*w*4,right=left+(w-1)*4;
    if(data[left+3]&&data[right+3]&&distance(data,left,right)<1200){
     const k=x/(w-1);
     let err=0;
     for(let c=0;c<3;c++)err+=sq(data[j+c]-data[left+c]*(1-k)-data[right+c]*k);
     if(err<30)score=-6
    }
   }
   if(data[j+3]<=16)score=-1e4;
   if(score>0)net.edge(net.source,i,Math.ceil(score*4));
   else net.edge(i,net.sink,Math.max(1,Math.ceil(-score*4)))
  }
  const side=net.solve(),chosen=new Uint8Array(n),labels=new Int32Array(n),queue=new Int32Array(n);
  let count=0,best=0,largest=0;
  for(let start=0;start<n;start++){
   if(labels[start]||side[start]<0)continue;
   count++;
   let mass=0,end=0;
   function take(i){
    if(labels[i]||side[i]<0)return;
    labels[i]=count;queue[end++]=i
   }
   take(start);
   for(let q=0;q<end;q++){
    const i=queue[q],x=i%w,y=Math.floor(i/w);
    mass+=(.25+alpha[i])/(1+3*(sq((x-l)/W-.5)+sq((y-t)/H-.5)));
    if(x)take(i-1);if(x<w-1)take(i+1);if(y)take(i-w);if(y<h-1)take(i+w)
   }
   if(mass>largest){largest=mass;best=count}
  }
  let area=0;
  if(best)for(let i=0;i<n;i++)if(labels[i]===best){chosen[i]=1;area++}
  // Fill small enclosed fragments only. Open gaps and larger holes such
  // as mug handles must stay transparent.
  labels.fill(0);
  for(let start=t*w;start<b*w;start++){
   if(start%w<l||start%w>=r)continue;
   if(chosen[start]||labels[start])continue;
   let end=0,open=false;
   const visit=i=>{if(!labels[i]&&!chosen[i]){queue[end++]=i;labels[i]=1}};
   visit(start);
   for(let q=0;q<end;q++){
    const i=queue[q],x=i%w,y=Math.floor(i/w);
    if(x<=l||x>=r-1||y<=t||y>=b-1){open=true;continue}
    visit(i-1);visit(i+1);visit(i-w);visit(i+w)
   }
   if(!open&&end<.018*area)for(let q=0;q<end;q++)chosen[queue[q]]=1
  }
  if(area<12||area>.995*W*H)throw Error('边界不清晰，请在主体四周留出少量背景');
  return region(w,h,chosen)
 }
 return {fit,correct,suggest,region,pixels}
})();
if(typeof module!=='undefined')module.exports=LocalCut;
