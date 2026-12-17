import {callHairstyles} from './call-hair-catalog.js';

export const idleIds=['breath-shift','tuck-hair','listen-cheek','sip-cup','shoulder-stretch','soft-laugh'];
const contact=new Set(['tuck-hair','listen-cheek','sip-cup']);
export const idleCupPath='anims/idle-cup.glb';
export function idleClip(gender,id,hair){
 if(!idleIds.includes(id))return null;
 const cast=gender==='male'?'marko':'mira';
 const style=id==='tuck-hair'&&callHairstyles[gender]?.some(option=>option.id===hair)?hair:null;
 const variant=style?'-'+style:'';
 return {id,additive:!contact.has(id),loop:id==='breath-shift',
   path:'anims/'+(contact.has(id)?cast+'-':'')+'idle-'+id+variant+'.glb',cup:id==='sip-cup'};
}
export const idleAssetPaths=[...new Set(Object.entries(callHairstyles).flatMap(([gender,looks])=>[
 ...idleIds.map(id=>idleClip(gender,id).path),...looks.map(({id})=>idleClip(gender,'tuck-hair',id).path),
])),idleCupPath];

// Holds no timers; the visible renderer ticks this policy. Continuous breathing
// is not an accent. Enforce cooldown across phase changes and interrupted clips.
export function createIdleSchedule(){
 let quietSince=null,nextAt=-Infinity,last=null,seenLaugh,sequence=0;
 return {
   resetQuiet(){quietSince=null},
   pick(now,phase,reaction,blocked,available){
     if(blocked){quietSince=null;return null}
     quietSince??=now;
     const quiet=now-quietSince;
     if(!available||quiet<1250||now<nextAt)return null;
     const laugh=reaction?.humor===true&&reaction.id!==seenLaugh;
     let action;
     if(laugh&&last!=='soft-laugh'&&phase!=='thinking'){
       seenLaugh=reaction.id;action='soft-laugh';
     }else if(quiet>=6000){
       action=last==='sip-cup'?'shoulder-stretch':'sip-cup';
     }else if(phase==='listening')action=last==='listen-cheek'?'tuck-hair':'listen-cheek';
     if(!action)return null;
     nextAt=now+[15000,17500,20000][sequence++%3];
     last=action;
     return action;
   }
 };
}
