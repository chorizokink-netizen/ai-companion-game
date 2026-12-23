import {Vector3,Quaternion} from 'three';
import {CALL_DIAGONAL_FOV,CALL_FOCUS_DROP,callFramingDistance,phoneEyeOffset,phoneVerticalFov} from './call-phone-camera.js';

export const HANDHELD_SCENARIOS=Object.freeze(['grip','distance','table','walk','show']);
const span=12;
const clamp=(v,l=0,h=1)=>Math.max(l,Math.min(h,v));
const mix=(a,b,t)=>a+(b-a)*t;
const rad=Math.PI/180;
const quint=t=>t*t*t*(t*(t*6-15)+10);
const rise=(t,a,b)=>quint(clamp((t-a)/(b-a)));
const hold=(t,a,b,c,d)=>rise(t,a,b)*(1-rise(t,c,d));
const mod=(n,d)=>(n%d+d)%d;

export function handheldRoom(gender){
 return gender==='male'?'loggia':'kitchen';
}

export function wantsRoomTour(text){
 const direct=text.replace(/«[^»]*»|“[^”]*”|"[^"]*"|„[^”]*”/gu,' ').replace(/,\s*/gu,' ');
 return /(?:^|[^\p{L}])(?:покаж(?:и|іть)[, ]+(?:(?:мені|нам|свою|свою́|свій|будь ласка)\s+){0,3}(?:кухню|лоджію|балкон|кімнату|що\s+(?:[ву]\s+тебе|там|позаду))|що\s+(?:там\s+)?(?:[ву]\s+тебе\s+)?позаду|show\s+(?:me\s+)?(?:(?:your|the)\s+)?(?:room|kitchen|balcony|loggia|what(?:'s| is) behind you)|pokaż\s+(?:mi\s+)?(?:kuchnię|balkon|pokój|loggię|co masz za sobą))(?=$|[^\p{L}])/iu.test(direct);
}

export const handheldRoomLine={
 uk:{female:'Дивись, ось мої рослини біля вікна.',male:'Дивись, який краєвид із моєї лоджії.'},
 en:{female:'Look, those are my plants by the window.',male:'Look at the view from my balcony.'},
 pl:{female:'Zobacz, tu są moje rośliny przy oknie.',male:'Zobacz, jaki widok mam z balkonu.'},
};

function between(x,a,b,c,t){
 // Quadratic route, no corner halfway through a handheld shot.
 return (1-t)*(1-t)*a[x]+2*t*(1-t)*b[x]+t*t*c[x];
}

/** Camera and actor story beats share one clock. Every deliberate phone
 * movement has zero starting/ending velocity; table is an absolute lens pose. */
export function sampleHandheld(scenario,t,layout,driftScale=1,travel=false,out={}){
 const {start,waypoint,seat,table,show}=layout;
 let side=-1,regrip=0,near=0,wide=travel?.22:0,dock=0,seatWeight=1,walking=0,tour=0,grip=1;
 let x=travel?seat[0]:start[0],z=travel?seat[2]:start[2],y=travel?seat[1]-.79:start[1]-.30,stage='held',stridePhase=0;
 if(scenario==='grip'){
   const first=rise(t,2.2,4.2),second=rise(t,7.5,9.1);
   side=mix(-1,1,first)-2*second;
   regrip=hold(t,2.2,3.15,3.25,4.2)+hold(t,7.5,8.2,8.45,9.1);
   if(regrip>.002)stage='regrip';
 }else if(scenario==='distance'){
   near=hold(t,1.4,2.35,2.95,4.25);
   wide=hold(t,4.7,6.1,7.1,9.55);
   if(near>.005)stage='near';
   else if(wide>.005)stage='wide';
 }else if(scenario==='table'&&!travel){
   dock=hold(t,1.4,3.1,8.8,10.7);
   grip=1-rise(t,2.65,3.25)+rise(t,8.5,9.05);
   if(t>=3.1&&t<=8.8)stage='table';
   else if(t>1.4&&t<3.1)stage='setting-down';
   else if(t>8.8&&t<10.7)stage='picking-up';
   wide=.17*dock;
 }else if(scenario==='walk'){
   const path=rise(t,2.9,7.5);
   walking=hold(t,2.9,3.9,6.5,7.5);
   stridePhase=mod((t-2.9)*.91,1);
   seatWeight=1-rise(t,1.1,2.9)+rise(t,7.5,9.5);
   x=between(0,start,waypoint,seat,path);
   z=between(2,start,waypoint,seat,path);
   y=mix(start[1],0,path)+mix(-.30,seat[1]-.79,path)*seatWeight;
   wide=hold(t,1.1,2.9,7.5,9.65)*.78+.22*rise(t,7.5,9.5);
   if(t>=9.5)stage='seated';
   else if(t>=7.5)stage='sitting';
   else if(t>=2.9)stage='walking';
   else if(t>=1.1)stage='standing';
   else stage='seated';
 }else if(scenario==='show'){
   tour=hold(t,2,4.5,7.7,10.2);
   if(t>=4.5&&t<=7.7)stage='showing';
   else if(t>2&&t<4.5)stage='turning';
   else if(t>7.7&&t<10.2)stage='returning';
   wide=hold(t,.5,2,9.4,11.3)*.51;
 }
 // A quiet call rests the phone off-screen. Only the deliberate camera
 // gestures engage the upper-body contact solver, with soft endpoints.
 const armActivity=scenario==='held'||scenario==='distance'?0:
   hold(t,0,.9,span-.8,span);
 Object.assign(out,{scenario,stage,elapsed:t,armActivity,side,regrip,near,wide,dock,seat:seatWeight,stride:walking,
   stridePhase,rising:stage==='standing',direction:1,lensBounds:layout.lensBounds,show:tour,grip,x,y,z,driftScale,table,showAt:show});
 return out;
}

const auto=Object.freeze([
 [8,'distance'],[24,'grip'],[44,'table'],[70,'walk'],[96,'show'],[123,'return'],
]);
export function createHandheldStory(){
 let last,life=0,index=0,event=null,quiet=0,travel=false,drift=1,pace=1,after=-Infinity,requested=null;
 const sample={};
 return {
   reset(){last=undefined;quiet=0;drift=1;pace=1;requested=null;if(event)event.onPoint=null;},
   cancelTour(){
     requested=null;
     if(event?.name==='show')event.onPoint=null;
   },
   show(onPoint){
     if(event?.name==='show'&&event.elapsed<7.7){
       if(!event.pointed){event.onPoint=onPoint;event.manual=true;}
     }else requested=onPoint;
     return true;
   },
   tick(now,{speaking,reduced,spatial,locomotion=true,swiping=false,holdFrame=false,override,at},layout){
     const dt=last===undefined?0:clamp((now-last)*.001,0,.125);
     last=now;life+=dt;
     quiet=speaking?0:quiet+dt;
     const strength=reduced?0:speaking?.22:swiping?.42:holdFrame?.32:1;
     drift=reduced?0:mix(drift,strength,1-Math.exp(-dt/(speaking?.18:.52)));
     if(HANDHELD_SCENARIOS.includes(override)){
       if(event?.override!==override)event={name:override,elapsed:0,override};
       const t=Number.isFinite(at)?clamp(at,0,span):Math.min(span,event.elapsed+=dt);
       return sampleHandheld(override,t,layout,drift,false,sample);
     }
     if(event?.override)event=null;
     if(!event&&index===auto.length&&life>=Math.max(after+57,182)){index=0;life=0;after=-Infinity}
     if(requested&&spatial&&!reduced&&(!event||['grip','distance'].includes(event.name))){
       // Handheld adjustments are safe to ease out of; a seated/standing
       // transition or the tabletop pickup must finish before changing aim.
       const entry=event?{side:sample.side,regrip:sample.regrip,near:sample.near,wide:sample.wide}:null;
       event={name:'show',elapsed:0,manual:true,onPoint:requested,entry};
       requested=null;pace=1;
     }
     // Keep the tighter chest-up framing on very compact phones instead of
     // automatically pulling back to show the room. A requested tour still
     // takes the explicit branch above and manual swipe still controls aim.
     if(!event&&!reduced&&!holdFrame){
       if(index<auto.length&&life>=auto[index][0]&&quiet>=2.3&&life>=after+10&&!swiping){
         const name=auto[index++][1];
         const needsWalk=name==='walk'||name==='return';
         if((!needsWalk||spatial&&locomotion)&&(name!=='show'||spatial))event={name,elapsed:0};
       }
     }
     if(event&&!reduced){
       const name=event.name;
       pace=mix(pace,speaking&&!event.manual?.56:1,1-Math.exp(-dt/.43));
       const t=event.elapsed+=dt*pace;
       if(t>=span){
         if(name==='walk')travel=true
         if(name==='return')travel=false
         event=null;after=life;pace=1;
       }else{
         const sampleAt= name==='return'?span-t:t;
         const state=sampleHandheld(name==='return'?'walk':name,sampleAt,layout,drift,travel,sample);
         if(name==='return'){state.rising=state.stage==='sitting';state.direction=-1;}
         if(event.entry&&t<1.10){
           const blend=rise(t,0,1.10);
           for(const [key,value] of Object.entries(event.entry))state[key]=mix(value,state[key],blend);
         }
         if(name==='show'&&state.show>=.68&&event.onPoint&&!event.pointed){
           const point=event.onPoint;event.onPoint=null;event.pointed=true;
           point();
         }
         return state;
       }
     }
     return sampleHandheld('held',0,layout,drift,travel,sample);
   }
 };
}

/** Drive a cropped phone lens in world metres while keeping an eye-level face-call composition. */
export function createHandheldCamera(camera,eye,authorTarget,authorDistance){
 const oldPos=new Vector3(),oldRot=new Quaternion(),look=new Vector3(),center=new Vector3(),pose=new Vector3();
 const viewOffset=new Vector3(),basePos=new Vector3(),track=new Vector3(),predictedEye=new Vector3(),currentEye=new Vector3(),screenEye=new Vector3();
 let keepRoll=0;
 const aim=()=>{
   camera.lookAt(look);camera.rotateZ(keepRoll*rad);camera.updateMatrixWorld(true);
 };
 const follow=frameEye=>{
   // The seat/walk mocap changes the real eye height as well as root
   // translation. Move both lens and target by that delta in *every* beat
   // (including the dock and room tour) rather than aiming up at the face.
   track.copy(frameEye).sub(currentEye);
   currentEye.copy(frameEye);
   camera.position.add(track);
   look.add(track);
   pose.copy(camera.position);
   aim();
 };
 return (state,{seconds,view,spatial,reduced,warmStart=1,probe},draw)=>{
   const oldFov=camera.fov,newFov=phoneVerticalFov(camera.aspect,CALL_DIAGONAL_FOV);
   oldPos.copy(camera.position);oldRot.copy(camera.quaternion);
   const meters=callFramingDistance(authorDistance,oldFov,newFov);
   const d=clamp((meters-.075*state.near+.105*state.wide)*(view?.zoom??1),meters*.78,meters*1.20);
   const sx=state.x,sy=state.y,sz=state.z;
   const blend=state.dock;
   const amp=(reduced?0:state.driftScale)*(1-blend);
   const walk=reduced?0:state.stride;
   const wag=.52*Math.sin(seconds*1.41+.6)+.28*Math.sin(seconds*2.83)+.19*Math.sin(seconds*.66+1.2);
   const dip=.58*Math.sin(seconds*1.78)+.25*Math.sin(seconds*.68+1.89)+.17*Math.sin(seconds*3.46+.47);
   const steps=Math.cos(state.stridePhase*Math.PI*4),sway=Math.sin(state.stridePhase*Math.PI*2);
   predictedEye.set(eye.x+sx,eye.y+sy,eye.z+sz);
   center.copy(predictedEye);currentEye.copy(predictedEye);
   const yaw=(view?.yaw??0)*rad;
   // Vertical swipes adjust a small eye-level range, never a chin-up shot.
   viewOffset.set(d*Math.sin(yaw),phoneEyeOffset(view?.pitch),d*Math.cos(yaw));
   pose.copy(center).add(viewOffset);
   pose.x+=state.side*(.024+.013*state.wide)-.025*state.regrip+amp*(.008*wag+.004*walk*sway);
   pose.y+=amp*(.004*dip+.003*walk*steps);
   pose.z+=amp*.006*Math.sin(seconds*1.16+.2);
   look.copy(center);look.y-=CALL_FOCUS_DROP;
   if(blend>.0001){
     // The old table height pointed the lens up into the face. The resting
     // phone is propped at eye level; easing to/from it keeps the same target.
     basePos.set(center.x+.035+viewOffset.x*.60,center.y+phoneEyeOffset(view?.pitch),center.z+viewOffset.z);
     pose.lerp(basePos,blend);
   }
   if(spatial&&state.show>.0001){
     // Show the window/props by moving the phone sideways, not by turning
     // away from Mira. The room remains visible beside her centered face.
     pose.x-=Math.sign(state.showAt[0])*.19*state.show;
     pose.z-=.028*state.show;
   }
   // The static background opens through the same eye-level composition.
   if(warmStart<1&&!view){
     basePos.set(center.x,center.y+phoneEyeOffset(0),center.z+meters);
     pose.lerpVectors(basePos,pose,warmStart);
   }
   if(state.lensBounds)pose.x=clamp(pose.x,...state.lensBounds);
   pose.y=Math.max(center.y+.003,pose.y);
   const roll=amp*(.34*wag+.15*state.side+.15*walk*sway+.52*state.regrip);
   camera.position.copy(pose);
   keepRoll=roll;
   camera.fov=newFov;
   camera.updateProjectionMatrix();aim();
   try{
     const drawn=draw(follow);
     if(probe){
       screenEye.copy(currentEye).project(camera);
       probe({camera:pose.toArray(),target:look.toArray(),actor:[sx,sy,sz],roll,widthDistance:pose.distanceTo(look),fov:newFov,
         eye:currentEye.toArray(),eyeNdc:[screenEye.x,screenEye.y],lensAboveEye:pose.y-currentEye.y,view:view?{...view}:null});
     }
     return drawn;
   }finally{
     camera.position.copy(oldPos);camera.quaternion.copy(oldRot);
     camera.fov=oldFov;camera.updateProjectionMatrix();camera.updateMatrixWorld();
   }
 };
}
