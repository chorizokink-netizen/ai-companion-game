// Frozen QA seeds and deterministic timings for local offline review clips only.
import {makeIdleMotion,transitionGain} from "../../../src/ai/neural-idle-motion.mjs";
import {safeIdleFrame} from "../../../src/ai/neural-idle-state-player.mjs";
import {readFileSync,writeFileSync} from "node:fs";
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),"utf8"));
const safe=read("../neural-v6-transitions/safe-listen-cut-windows.json").variants;
const closures=read("../neural-v6-transitions/blink-metrics.json").clips;
const out={};
for(const [who,lighting] of [["mira-1","day"],["marko-2","night"]]){
 const seed=[...who].reduce((a,c)=>Math.imul(a^c.charCodeAt(0),16777619)>>>0,17653);
 const motion=makeIdleMotion(seed), req=188;
 const r=safe[who+"/"+lighting].inclusiveSafeFrameRanges;
 const c=closures[who+"-"+(lighting==="night"?"night-listen":"listen")+".mp4"].measuredClosureFrameIndices;
 let cut=req+3;
 while(!safeIdleFrame(cut/25,r,c))cut++;
 let resume=cut+1;
 while(!safeIdleFrame(resume/25,r,c))resume++;
 out[who+"-"+lighting]={who,lighting,req,cut,resume,motion:Array.from({length:500},(_,i)=>motion(i/25,i<req||i>cut ? 1:transitionGain((i-req)*40)))};
}
writeFileSync(process.argv[2],JSON.stringify(out));
