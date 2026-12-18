import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
const review=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(review,"../../..");
const read=name=>fs.readFile(path.join(review,name),"utf8").then(JSON.parse);
const source=await read("verified-source.json");
for(const [file,expected] of Object.entries(source.sha256)){
 assert.equal(createHash("sha256").update(await fs.readFile(path.join(root,file))).digest("hex"),expected,`Retest modified source: ${file}`);
}
const faces=["mira-1","mira-2","mira-3","marko-1","marko-2","marko-3"];
const state=["listen","reaction","speech","listen","reaction","speech","listen","reaction","speech","listen"];
const results=[];
for(const engine of ["chromium","webkit"]){
 const table=await read(`reaction-${engine}.json`);
 const csv=await fs.readFile(path.join(review,`reaction-${engine}.csv`),"utf8");
 assert.equal(csv.trimEnd().split("\n").length,101);
 assert.equal(table.engine,engine);assert.equal(table.count,100);
 for(const variant of ["before","after"]) assert.equal(table.summary[variant].latencyMs.n,50);
 const latency=table.summary.after.latencyMs;
 assert.equal(latency.notMeasured,0);
 assert.ok(Number.isFinite(latency.p95)&&latency.p95<=300);
 const cycles=[];
 for(const face of faces){
  const cycle=await read(`full-cycle-${engine}/bench-${engine}-${face}.json`);
  assert.equal(cycle.engine,engine);assert.equal(cycle.who,face);
  const events=cycle.events;
  assert.deepEqual(events.map(x=>x.kind),state);
  for(const i of [1,4,7]){
   const [r,s,l]=events.slice(i,i+3);
   const reactionToSpeech=s.painted-r.painted;
   const speechToListen=l.painted-s.painted;
   assert.ok(reactionToSpeech>0&&reactionToSpeech<=3000,`Long reaction-to-speech: ${face}/${engine} ${reactionToSpeech}`);
   assert.ok(speechToListen>0&&speechToListen<=3000,`Long speech-to-listen: ${face}/${engine} ${speechToListen}`);
   cycles.push({face,reactionToSpeech,speechToListen,first:r.latencyMs});
  }
 }
 results.push({engine,before:table.summary.before.latencyMs,after:latency,full:table.summary.after.fullMs,
  cycles:cycles.length,cyclesWithin300:cycles.filter(r=>r.first<=300).length,
  longestReactionToSpeech:Math.max(...cycles.map(r=>r.reactionToSpeech)),
  longestSpeechToListen:Math.max(...cycles.map(r=>r.speechToListen))});
}
const visible=await read("webkit-visible-return.json");
assert.ok(visible.q.time-visible.p.time>.12&&visible.q.frames>visible.p.frames);
console.log(JSON.stringify({gates:"passed",results},null,2));
