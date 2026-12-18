import assert from "node:assert/strict";
import {makeIdleMotion,neutralMotion,transitionGain} from "../../../src/ai/neural-idle-motion.mjs";
import {safeIdleFrame} from "../../../src/ai/neural-idle-state-player.mjs";
import {readFileSync,writeFileSync} from "node:fs";
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),"utf8"));
const profiles=read("./anchors.json");
const windows=read("../neural-v6-transitions/safe-listen-cut-windows.json").variants;
const closures=read("../neural-v6-transitions/blink-metrics.json").clips;
const seeds=Object.keys(profiles).map(p=>[p,[...p].reduce((a,c)=>Math.imul(a^c.charCodeAt(0),16777619)>>>0,17653)]);
const result={method:"180 seconds per portrait on the 25 fps timebase; 2 second segment (50 frames) sliding by one frame, each of 5 motion values quantized to 0.01; duplicates under 30 seconds; exact compositor values, not analysis of visible head-pose angle in source.",portraits:{}};
for(const [portrait,seed] of seeds){
 const motion=makeIdleMotion(seed), direct=makeIdleMotion(seed), skipped=makeIdleMotion(seed);
 const tuples=[], bounds={rollDeg:0,headX:0,shoulderY:0,gazeX:0,gazeY:0};
 for(let i=0;i<180*25;i++){
  const m=motion(i/25);
  for(const [k,v] of Object.entries(m))bounds[k]=Math.max(bounds[k],Math.abs(v));
  tuples.push(Object.values(m).map(v=>Math.round(v*100)).join(","));
 }
 for(const second of [0,5,11,45,91,120,165])assert.deepEqual(direct(second),skipped(second));
 assert.deepEqual(makeIdleMotion(seed)(166),motion(166));
 for(const k of Object.keys(neutralMotion))assert.ok(motion(117,0)[k]===0);
 assert.ok(bounds.rollDeg<=1.15 && bounds.shoulderY<=2.9 && bounds.gazeX<=1.65);
 let duplicateUnder30s=0;
 const prior=new Map();
 for(let i=0;i<=tuples.length-50;i++){
  const sig=tuples.slice(i,i+50).join(";");
  const last=prior.get(sig);
  if(last!==undefined&&i-last<750)duplicateUnder30s++;
  prior.set(sig,i);
 }
 assert.equal(duplicateUnder30s,0);
 const forbidden=Object.fromEntries(["day","night"].map(light=>{
  const k=portrait+(light==="night"?"-night-listen":"-listen")+".mp4", close=closures[k].measuredClosureFrameIndices;
  const r=windows[portrait+"/"+light].inclusiveSafeFrameRanges;
  let excluded=0, closureInGuard=0;
  for(let n=0;n<1500;n++){
   const cyclicProximity=close.some(c=>Math.min(Math.abs(c-n),1500-Math.abs(c-n))<=5);
   if(cyclicProximity&&!safeIdleFrame(n/25,r,close))excluded++;
   if(cyclicProximity&&safeIdleFrame(n/25,r,close))closureInGuard++;
  }
  assert.equal(closureInGuard,0);
  return [light,{nearBlinkPhasesExcluded:excluded,nearBlinkPhasesAllowed:closureInGuard}];
 }));
 assert.ok(profiles[portrait].speech.minEar>.22 && profiles[portrait].speech.audioOnsetMs>=0);
 for(const light of ["day","night"]){assert.equal(profiles[portrait].reactionLastFramesEar[light].length,3);assert.ok(Math.min(...profiles[portrait].reactionLastFramesEar[light])>.22);}
 result.portraits[portrait]={seed,seconds:180,checkedMotionSegments:tuples.length-49,duplicateUnder30s,bounds,forbidden};
}
assert.equal(transitionGain(0),1);assert.equal(transitionGain(120),0);assert.equal(transitionGain(125),0);
writeFileSync(new URL("./motion-qa.json",import.meta.url),JSON.stringify(result,null,2)+"\n");console.log("6/6 motion/bound/blink guards verified");
