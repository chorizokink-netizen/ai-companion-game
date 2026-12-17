const clamp = (x,lo=0,hi=1) => Math.min(hi,Math.max(lo,x));
const ease = t => {t=clamp(t);return t*t*(3-2*t);};
const pulse=(age,rise,hold,fall)=>age<0?0:age<rise?ease(age/rise):age<rise+hold?1:1-ease((age-rise-hold)/fall);

export function createFaceRhythm(random=Math.random){
 let blink=-Infinity,nextBlink,pauseBlink,cycleStart,lensUntil,cycleEnd,side=1,yaw=0,pitch=0;
 let question=-Infinity,warm=-Infinity,warmKind=null;
 function cycle(at){
   const span=3800+2400*random();
   cycleStart=at;
   // This is a time budget, not the probability of choosing a long eye animation.
   lensUntil=at+span*(.66+.08*random());
   cycleEnd=at+span;
   side*=-1;
   yaw=side*(.14+.09*random());
   pitch=.04+.105*random();
 }
 return {
   question(now){question=now;},
   warm(kind,now){warmKind=kind;warm=now;},
   reset(){nextBlink=pauseBlink=undefined;blink=-Infinity;cycleStart=undefined;},
   sample(now,reduced=false,paused=false){
     if(nextBlink===undefined)nextBlink=now+2000+4000*random();
     if(!paused)pauseBlink=undefined;
     else pauseBlink??=Math.max(now+650,blink+1750)+750*random();
     if(now>=Math.min(nextBlink,pauseBlink??Infinity)){
       blink=now;nextBlink=now+2000+4000*random();pauseBlink=undefined;
     }
     if(cycleStart===undefined||now>=cycleEnd)cycle(now);
     const blinkValue=pulse(now-blink,55,18,112);
     const g=warmKind==='greeting'?pulse(now-warm,270,920,650):pulse(now-warm,180,840,560);
     const scanning=reduced?.42:1;
     const excursion=now<lensUntil?0:pulse(now-lensUntil,100,Math.max(0,cycleEnd-lensUntil-240),140);
     const saccade=now<lensUntil&&now-cycleStart>440 ? .023*pulse((now-cycleStart)%1410-530,70,30,95) : 0;
     return {blink:blinkValue,contact:now<lensUntil,
       yaw:(yaw*excursion+side*saccade)*scanning,pitch:pitch*excursion*scanning,
       brow:pulse(now-question,180,250,560),smile:g,warm:g>.04?warmKind:null};
   }
 };
}

// Retain HeadBox's sculpted lip silhouettes; use jaw and complementary
// ARKit morphs to distinguish the round aperture from forward protrusion.
const vowels={
 O:[0,.70,.14],
 U:[.26,.28,.78],
};
const noRefinement=[0,0,0];
export function rocketboxRoundedMouth(from,to,mix){
 const a=vowels[from]??noRefinement,b=vowels[to]??noRefinement;
 return {jawOpen:a[0]+(b[0]-a[0])*mix,mouthFunnel:a[1]+(b[1]-a[1])*mix,mouthPucker:a[2]+(b[2]-a[2])*mix};
}

// Sculpt the existing O/U mouth targets on the imported face, once. This
// isolates lip aperture from jaw travel and adds no morph slots or GLB bytes.
export function refineRocketboxRoundVowels(mesh,gender){
 if(mesh.material?.name!=='Rocketbox_Head')return;
 const geo=mesh.geometry,positions=geo?.attributes?.position,targets=geo?.morphAttributes?.position;
 const dict=mesh.morphTargetDictionary;
 if(!positions||!targets||!dict||!geo.morphTargetsRelative||geo.userData.callRoundVowels)return;
 const [o,u,jaw,funnel]=['viseme_O','viseme_U','jawOpen','mouthFunnel'].map(name=>targets[dict[name]]);
 if(!o||!u||!jaw||!funnel)return;
 const [centerY,centerZ]=gender==='male'?[1.615,.127]:[1.551,.052];
 const newO=o.clone(),newU=u.clone();
 for(let i=0;i<positions.count;i++){
   const x=positions.getX(i),y=positions.getY(i),z=positions.getZ(i);
   const vol=(1-ease((Math.abs(x)-.022)/.031))*(1-ease((Math.abs(y-centerY)-.009)/.020));
   const lip=vol*ease((z-centerZ+.018)/.011)*ease((funnel.getZ(i)-.00025)/.002);
   if(lip<.0001)continue;
   const lower=Math.min(0,jaw.getY(i));
   newO.setXYZ(i,o.getX(i)-x*.24*lip,o.getY(i)+lower*.31*lip,o.getZ(i)+.0015*lip);
   newU.setXYZ(i,u.getX(i)-x*.36*lip,u.getY(i)+lower*.26*lip,u.getZ(i)+.0045*lip);
 }
 targets[dict.viseme_O]=newO;targets[dict.viseme_U]=newU;
 geo.userData.callRoundVowels=true;
}
