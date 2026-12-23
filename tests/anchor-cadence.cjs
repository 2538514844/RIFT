// Recompute the real-time presentation report from the saved browser runs.
// A write before the next requestAnimationFrame can replace an unseen picture.
const {readFileSync}=require('node:fs');
const {basename}=require('node:path');
const assert=require('node:assert/strict');

const prefixes=process.argv.slice(2);
assert.ok(prefixes.length,'请指定同名工程的文件前缀');
const round=x=>Number(x.toFixed(2));
const timing={start:[],firstGap:[],restore:[],writes:[],refresh:[]};
const gaps=[],late=[],incomplete=[];
let runs=0,count=0,written=0,observed=0;
function stats(values){
 const list=values.slice().sort((a,b)=>a-b);
 const at=p=>round(list[Math.floor(p*list.length)]);
 return {count:list.length,median:at(.5),p95:at(.95),max:round(list.at(-1))}
}
function intervals(arr,key,name){
 for(let i=2;i<arr.length;i++){
  const gap=arr[i][1]-arr[i-1][1];
  assert.ok(gap>=0);
  timing[key].push(gap);
  if(key==='refresh'&&gap>=2000/30)gaps.push([name,arr[i][0],round(gap)])
 }
}
for(const prefix of prefixes)for(const browser of ['chrome','edge']){
 const records=JSON.parse(readFileSync(prefix+'-'+browser+'-live.json'));
 assert.equal(records.length,3,'每个工程在两种浏览器各播三次');
 for(const [i,r] of records.entries()){
  const name=basename(prefix)+'-'+browser+'-'+(i+1);
  const active=r.seen.filter(s=>s[3]);
  assert.ok(r.count>2&&active.length>=2&&r.refresh.length>=2);
  const expected=Array.from({length:r.count},(_,j)=>j);
  for(const [set,actual] of [['writes',active],['refresh',r.refresh]]){
   const frames=actual.map(q=>q[0]);
   const missing=expected.filter(n=>!frames.includes(n));
   assert.deepEqual(missing,set==='writes'?r.missing:r.missedRefresh);
   if(frames.length!==r.count||frames.some((n,j)=>n!==j))incomplete.push({name,set,missing,length:frames.length});
   intervals(actual,set,name)
  }
  assert.equal(r.seen.at(-1)[0],r.count-1);
  assert.equal(r.seen.at(-1)[3],false);
  for(const [picture,,head] of active)if(head!==picture)late.push([name,picture,head]);
  timing.start.push(active[0][1]);
  timing.firstGap.push(active[1][1]-active[0][1]);
  timing.restore.push(r.seen.at(-1)[1]-active.at(-1)[1]);
  written+=new Set(active.map(s=>s[0])).size;
  observed+=new Set(r.refresh.map(s=>s[0])).size;
  runs++;count+=r.count
 }
}
console.log(JSON.stringify({runs,count,written,observed,incomplete,
 milliseconds:Object.fromEntries(Object.entries(timing).map(([k,v])=>[k,stats(v)])),
 refreshGapsAtLeastTwoFrames:gaps.length,largestGaps:gaps.sort((a,b)=>b[2]-a[2]).slice(0,10),
 drawingBehindHead:late.length,largestLag:Math.max(0,...late.map(([,n,f])=>f-n))},null,2));
if(incomplete.length)process.exitCode=1;
