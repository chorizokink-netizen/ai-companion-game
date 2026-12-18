import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
const [src,out,engine="webkit"]=process.argv.slice(2);
assert.ok(src&&out&&["chromium","webkit"].includes(engine),"Usage: node combine-groups.mjs <groups-directory> <output-directory> [engine]");
const ids=["mira-1","mira-2","mira-3","marko-1","marko-2","marko-3"];
const fields=["latencyMs","fullMs","gateMs","seekMs","decodeDrawMs","paintMs"];
const variants=["before","after"];
let version,device;const rows=[];
for(const [i,portrait] of ids.entries()){
 const n=i<2?9:8;
 const read=name=>fs.readFile(path.join(src,portrait,`reaction-${engine}.${name}.json`),"utf8").then(JSON.parse);
 const group=await read("checkpoint");
 const meta=JSON.parse(await fs.readFile(path.join(src,portrait,`reaction-${engine}.json`),"utf8"));
 assert.equal(meta.engine,engine);
 assert.equal(meta.count,2*n);
 version??=meta.version;device??=meta.device;
 assert.equal(meta.version,version);assert.equal(meta.device,device);
 assert.equal(group.length,2*n);
 for(const variant of variants){
  const rr=group.filter(r=>r.portrait===portrait&&r.variant===variant);
  assert.deepEqual(rr.map(r=>r.trial).sort((a,b)=>a-b),Array.from({length:n},(_,i)=>i+1));
  assert.ok(rr.every(r=>r.light==="day"&&Number.isFinite(r.phase)));
 }
 for(let trial=1;trial<=n;trial++) assert.equal(group.find(r=>r.variant==="before"&&r.trial===trial).phase,group.find(r=>r.variant==="after"&&r.trial===trial).phase);
 rows.push(...group);
}
assert.equal(rows.length,100);
const stats=(rows,key)=> {
 const a=rows.map(x=>Number.isFinite(x[key])?x[key]:Infinity).sort((a,b)=>a-b);
 const at=q=>{const x=a[Math.ceil(a.length*q)-1];return Number.isFinite(x)?x:null};
 return {n:a.length,p50:at(.5),p95:at(.95),max:at(1),notMeasured:a.filter(x=>!Number.isFinite(x)).length};
};
const result={engine,version,device,count:100,batching:process.env.IDLE_GROUP_LABEL||"У WebKit портрети проганялися в окремих сеансах браузера.",summary:{}};
for(const variant of variants){
 const r=rows.filter(x=>x.variant===variant);assert.equal(r.length,50);
 result.summary[variant]={...Object.fromEntries(fields.map(k=>[k,stats(r,k)])),
  bridge:r.filter(x=>x.bridge).length,warmed:r.filter(x=>x.warmed).length,
  prePresented:r.filter(x=>x.presentedPaused).length,
  withNetwork:r.filter(x=>x.reactionRequestsInWindow).length,predecoded:r.filter(x=>x.readyStateAtRequest>=2).length,
  worst:r.filter(x=>x.status==="painted").sort((a,b)=>b.latencyMs-a.latencyMs)[0]};
}
const keys=[...new Set(rows.flatMap(Object.keys))],field=x=>x==null?"":/[",\n\r]/.test(String(x))?`"${String(x).replaceAll('"','""')}"`:String(x);
await fs.mkdir(out,{recursive:true});
await fs.writeFile(path.join(out,`reaction-${engine}.json`),JSON.stringify(result,null,2)+"\n");
await fs.writeFile(path.join(out,`reaction-${engine}.csv`),[keys.join(","),...rows.map(row=>keys.map(k=>field(row[k])).join(","))].join("\n")+"\n");
console.log(JSON.stringify(result));
