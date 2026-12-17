import {choosePiperStyle} from './ai/piper-style.mjs';

export const EXPRESSION_LIMIT=.40;
const ease=n=>{const t=Math.max(0,Math.min(1,n));return t*t*(3-2*t)};
const channels={
 joy:{mouthSmileLeft:.36,mouthSmileRight:.34,cheekSquintLeft:.34,cheekSquintRight:.36,eyeSquintLeft:.24,eyeSquintRight:.26},
 empathy:{browInnerUp:.24,browOuterUpLeft:.055,browOuterUpRight:.055,eyeSquintLeft:.08,eyeSquintRight:.08},
 surprise:{browInnerUp:.16,browOuterUpLeft:.18,browOuterUpRight:.17,eyeWideLeft:.23,eyeWideRight:.23},
 thought:{browInnerUp:.07,browOuterUpLeft:.08,eyeSquintLeft:.08,eyeSquintRight:.065},
 micro:{mouthSmileLeft:.14,mouthSmileRight:.12,cheekSquintLeft:.13,cheekSquintRight:.12,eyeSquintLeft:.085,eyeSquintRight:.08},
 neutral:{},
};
const durations={joy:320,empathy:390,surprise:250,thought:260,micro:300,neutral:320};
export const expressionChannels=[...new Set(Object.values(channels).flatMap(Object.keys))];
const attention={
 joy:{hold:1650},empathy:{hold:1650},surprise:{hold:420},thought:{hold:500},micro:{hold:850},neutral:{hold:0},
};

export function spokenEmotion(text,mood,style=choosePiperStyle(text)){
 // An actual Piper segment's selected prosody takes precedence over a stale
 // caption. Surprise/thought are semantic cues without special Piper presets.
 if(style==='sad')return 'empathy';
 if(style==='happy')return 'joy';
 if(mood==='sad')return 'empathy';
 if(mood==='surprised')return 'surprise';
 if(mood==='happy'&&style!=='warm')return 'joy';
 return 'neutral';
}

export function createCallEmotions(){
 let from={},to={},at=0,duration=320,kind='neutral',until=Infinity,gazeAt=-Infinity,side=-1,previousSurprise=-Infinity;
 function values(now){
   const t=ease((now-at)/duration);
   return Object.fromEntries(expressionChannels.map(k=>[k,(from[k]??0)+((to[k]??0)-(from[k]??0))*t]));
 }
 function transition(next,now,hold=attention[next].hold,force=false){
   if(next==='surprise'&&now-previousSurprise<2000)return;
   if(next===kind&&!force){if(kind!=='neutral')until=now+duration+hold;return}
   if(next==='surprise')previousSurprise=now;
   from=values(now);to=channels[next];at=now;
   duration=next==='neutral'?Math.max(300,durations[kind]):durations[next];kind=next;
   until=next==='neutral'?Infinity:now+duration+hold;
 }
 return {
   speak(text,mood,style,now,remaining=0){
     const next=spokenEmotion(text,mood,style);
     if(next==='neutral'&&kind==='thought')return; // Let the pre-answer gaze settle naturally.
     transition(next,now,next==='surprise'?attention.surprise.hold:Math.max(attention[next].hold,remaining-360));
   },
   listen(reaction,now){
     if(reaction?.mood==='sad')transition('empathy',now);
     else if(reaction?.humor||reaction?.mood==='happy')transition('micro',now);
   },
   think(now){gazeAt=now;side*=-1;transition('thought',now,attention.thought.hold,true)},
   clear(now){transition('neutral',now)},
   sample(now,reduced=false){
     if(now>=until)transition('neutral',until);
     const age=now-gazeAt;
     const focus=age>=0&&age<820?ease(age/250)*ease((820-age)/300):0;
     const scale=reduced?.52:1;
     const morphs=values(now);
     if(reduced)for(const k of expressionChannels)morphs[k]*=scale;
     return {kind,morphs,gaze:focus,yaw:side*.31*focus*scale,pitch:-.23*focus*scale};
   }
 };
}
