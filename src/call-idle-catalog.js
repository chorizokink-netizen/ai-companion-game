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

// Accents depend on the call, never on a new timer waking a background tab.
export function nextIdleAccent(phase,happy,sequence){
 if(happy&&phase!=='thinking')return 'soft-laugh';
 if(phase==='listening')return sequence%2===0?'listen-cheek':'tuck-hair';
 if(phase==='thinking')return sequence%2===0?'tuck-hair':'shoulder-stretch';
 return ['shoulder-stretch','sip-cup','tuck-hair'][sequence%3];
}
