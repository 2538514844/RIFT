// The worker receives only immutable pixels and primitive, validated recipes.
self.onmessage=({data})=>{
 const {id,op,t,r,f,index,options,pixels}=data;
 try{
  let result;
  if(op==='stroke')result=RefineBrush.stroke(t,r,f,index,options,pixels);
  else if(op==='spread'){
   result=[];
   for(let i=0;i<data.updates.length;i++){
    const [frame,patch]=data.updates[i];
    const next=data.transfer?MatteRecipe.transfer(t,r,frame,index,patch,false):
     MatteRecipe.apply(t,frame,index,patch,false);
    if(frame!==next)result.push(next);
    if(i%5===0)self.postMessage({id,progress:(i+1)/data.updates.length})
   }
  }else if(op==='freeze'){
   const samples=[];
   for(let i=0;i<r.frames.length;i++){
    samples.push(MatteRecipe.output(t,r,r.frames[i]));
    if(i%12===0)self.postMessage({id,progress:(i+1)/r.frames.length})
   }
   result=samples
  }else throw Error('不支持的精修操作');
  self.postMessage({id,result})
 }catch(e){self.postMessage({id,error:e.message})}
};
