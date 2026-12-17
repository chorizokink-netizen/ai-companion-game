import {expressionChannels} from './call-emotions.js';

export const CALL_EXPRESSION_TARGETS=['callJoyV7','callSadV7','callSurpriseV7','callThoughtV7'];

const intensity={neutral:0,happy:.96,sad:.95,surprised:.97,thinking:.95};
const shape={happy:CALL_EXPRESSION_TARGETS[0],sad:CALL_EXPRESSION_TARGETS[1],
 surprised:CALL_EXPRESSION_TARGETS[2],thinking:CALL_EXPRESSION_TARGETS[3]};
const jaw={happy:.13,surprised:.37};
const rbHeads=new WeakSet();
const aliases={warm:'neutral',concerned:'sad',thoughtful:'thinking'};
export function callMood(emotion) {
 const mood=Object.hasOwn(aliases,emotion)?aliases[emotion]:emotion;
 return Object.hasOwn(intensity,mood)?mood:'neutral';
}

// Use the engine's baseline transitions, idle body/eyes and blink templates.
// The v7 shapes already contain cheek, lid, mouth and brow movement. Do
// not stack the strong stock sad/joy facial baselines on top of them.
export function installCallMoods(head,rocketbox=false) {
 if(rocketbox)rbHeads.add(head);
 const original=head.animMoods;
 const local={...original};
 for(const name of Object.keys(intensity)){
   const template=original[name]??original.neutral;
   const baseline=Object.fromEntries(rocketbox
     ?expressionChannels.map(k=>[k,0])
     :CALL_EXPRESSION_TARGETS.map(k=>[k,k===shape[name]?intensity[name]:0]));
   baseline.jawOpen=rocketbox?0:jaw[name]??0;
   // Rocketbox uses captured body motion and the call's eye/lid clock.
   // Legacy rigs retain their original idle templates.
   const exclude=rocketbox?new Set(['pose','head','eyes','blink','breathing','mouth','misc']):null;
   local[name]={...template,anims:template.anims.filter(a=>exclude
     ?!exclude.has(a.name)
     :a.name!=='pose'&&(name==='neutral'||(a.name!=='mouth'&&a.name!=='misc'))),baseline};
 }
 head.animMoods=local;
}

export function applyCallMood(head,phase,emotion) {
 const mood=phase==='thinking'?'thinking':callMood(emotion);
 if(rbHeads.has(head))return mood; // The realtime Rocketbox layer owns all expression weights.
 if(head.moodName!==mood)head.setMood(mood);
 const mouth=(jaw[mood]??0)*(phase==='speaking'?.20:1);
 if(head.getBaselineValue('jawOpen')!==mouth)head.setBaselineValue('jawOpen',mouth);
 const expression=shape[mood];
 if(expression){
   // During dialogue let visemes dominate the mouth instead of adding a
   // full open surprise or static smile to every phoneme.
   const target=intensity[mood]*(phase==='speaking'?(mood==='surprised'?.40:.56):1);
   if(head.getBaselineValue(expression)!==target)head.setBaselineValue(expression,target);
 }
 return mood;
}
