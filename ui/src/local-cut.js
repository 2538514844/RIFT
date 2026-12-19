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
 function fit(data,w,h,points){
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
  const runs=[];
  for(let i=0;i<n;){
   if(!selected[i]){i++;continue}
   const start=i;while(i<n&&selected[i])i++;
   runs.push(start,i-start)
  }
  return {w,h,runs}
 }
 return {fit}
})();
if(typeof module!=='undefined')module.exports=LocalCut;
