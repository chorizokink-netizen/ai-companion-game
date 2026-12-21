import {Euler,Quaternion,Uint8BufferAttribute,Vector3} from 'three';
import {hairClearance} from './rocketbox-hair-clearance.js';

export const GAZE_FOLLOW_MS=210;
export const REPLY_INHALE_MS=285;
const bound=(v,a,b)=>Math.max(a,Math.min(b,v));
const ease=t=>{t=bound(t,0,1);return t*t*(3-2*t)};
const damp=(a,b,ms,tau)=>a+(b-a)*(-Math.expm1(-ms/tau));
const rad=Math.PI/180;

export function createCallLifeClock(male=false){
 let last,angle=0,rate=.26,amount=0,reply=null,released=null,at=0;
 let idleYaw=0,idlePitch=0,idleRoll=0;
 const x={p:0,v:0,previous:null},y={p:0,v:0,previous:null};
 const spring=(s,input,ms)=>{
   if(s.previous===null){s.previous=input;return 0}
   const direction=bound((input-s.previous)/Math.max(ms,.001)*1000,-6,6);
   s.previous=input;
   // Damped angular-velocity response. Substeps keep the lag stable at low FPS.
   const target=bound(direction*.46,-1,1);
   const count=Math.max(1,Math.ceil(ms/12)),dt=ms/count*.001;
   for(let i=0;i<count;i++){
     s.v+=(target*160-160*s.p-18*s.v)*dt;
     s.p=bound(s.p+s.v*dt,-1,1);
   }
   return s.p;
 };
 let orbiting=false,headYaw=0,headPitch=0,read=0,write=0,size=0,targetYaw=0,targetPitch=0;
 const CAP=64, times=new Float64Array(CAP),ys=new Float32Array(CAP),ps=new Float32Array(CAP);
 return {
   prepare(now,at){if(at>now){reply={now,at};released=null}},
   cancel(){reply=null;released=null},
   reset(){last=undefined;orbiting=false;read=write=size=0;targetYaw=targetPitch=0;x.previous=y.previous=null;x.p=y.p=x.v=y.v=0;headYaw=headPitch=idleYaw=idlePitch=idleRoll=at=0;reply=null;released=null},
   sample(now,phase,view,headY,headX,reduced,face){
     const dt=last===undefined?16:bound(now-last,0,72);last=now;
     at=(at+dt*.001)%1000;
     const vy=view?.yaw??0,vp=view?.pitch??0;
     if(Math.abs(vy)>.6||Math.abs(vp)>.6)orbiting=true;
     if(orbiting){
       if(size===CAP){read=(read+1)%CAP;size--}
       times[write]=now;ys[write]=vy;ps[write]=vp;write=(write+1)%CAP;size++;
       while(size&&times[read]<=now-GAZE_FOLLOW_MS){
         targetYaw=ys[read];targetPitch=ps[read];read=(read+1)%CAP;size--;
       }
       if(!reduced){
         headYaw=damp(headYaw,bound(targetYaw*.72,-40,40)*rad,dt,170);
         headPitch=damp(headPitch,bound(targetPitch*.53,-11,11)*rad,dt,185);
       }
       if(Math.abs(vy)<.12&&Math.abs(vp)<.12&&Math.abs(headYaw)<.003&&Math.abs(headPitch)<.003&&
          Math.abs(targetYaw)<.12&&Math.abs(targetPitch)<.12){
         orbiting=false;headYaw=headPitch=0;read=write=size=0;
       }
     }
     rate=damp(rate,phase==='listening'?.207:phase==='speaking'?.30:.249,dt,750);
     angle=(angle+dt*rate/1000)%1;
     amount=damp(amount,phase==='speaking'?.24:.48,dt,310);
     // A short draw in and a longer release, rather than a symmetric sway.
     const idle=amount*(angle<.37?ease(angle/.37):1-ease((angle-.37)/.63));
     let inhale=0,lead=0;
     if(reply){
       lead=reply.at-now;
       if(lead>0)inhale=ease((now-reply.now)/(reply.at-reply.now))*.91;
       else{released=reply.at;reply=null}
     }
     if(released!==null){
       inhale=.91*(1-ease((now-released)/780));
       if(now-released>=780)released=null;
     }
     // Eyes move first. Then the neck gently joins an off-lens glance;
     // the much slower opposing tilt keeps successive breaths from looping alike.
     const stance=male?.73:.97, attentive=phase==='speaking'?.63:1;
     const clock=at+(male?1.27:0);
     const rest=orbiting||reduced?0:attentive;
     idleYaw=damp(idleYaw,rest*(.031*Math.sin(clock*.84)*stance+bound(face?.yaw??0,-.25,.25)*.21),dt,340);
     idlePitch=damp(idlePitch,rest*(.023*Math.sin(clock*1.14+.7)*stance+bound(face?.pitch??0,0,.16)*.17),dt,390);
     idleRoll=damp(idleRoll,rest*(.031*Math.sin(clock*.67+.5)*stance),dt,450);
     return {headYaw:reduced?0:headYaw,headPitch:reduced?0:headPitch,gaze:orbiting,
       idleYaw:reduced?0:idleYaw,idlePitch:reduced?0:idlePitch,idleRoll:reduced?0:idleRoll,
       hairYaw:reduced?0:spring(x,headY+headYaw,dt),hairPitch:reduced?0:spring(y,headX-headPitch,dt),
       breath:reduced?0:Math.max(idle,inhale),lead,rate,male};
   }
 };
}

// The mask is in the existing Rocketbox normalized bind coordinates. The
// face-facing center, crown roots and shoulder-height hem remain pinned.
// Keep the displacement in an exterior cone (sideways/out/back, not forward).
export function bindHairInertia(mesh,uniform,male){
 const m=mesh.material;
 if(m?.name!=='Rocketbox_Hair'||m.userData.callHairInertia)return;
 const weights=Uint8Array.from(atob(hairClearance[male?'marko':'mira']),c=>c.charCodeAt(0));
 if(weights.length!==mesh.geometry.attributes.position.count)return;
 mesh.geometry.setAttribute('callHairClearance',new Uint8BufferAttribute(weights,1,true));
 const before=m.onBeforeCompile,key=m.customProgramCacheKey();
 m.userData.callHairInertia=true;
 m.customProgramCacheKey=()=>key+'|rb-inertia-'+(male?'short':'long');
 m.onBeforeCompile=function(shader,renderer){
   before.call(this,shader,renderer);
   shader.uniforms.callHairInertia=uniform;
   shader.vertexShader='uniform vec2 callHairInertia; attribute float callHairClearance;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
     float side = smoothstep(.032,.122,abs(position.x));
     float back = 1.-smoothstep(-.105,-.018,position.z);
     float freeEdge = max(side,back) * (1.-smoothstep(${male?'.925,.980':'.815,.978'},position.y));
     freeEdge *= smoothstep(${male?'.710,.780':'.508,.588'},position.y);
     freeEdge *= callHairClearance;
     float outwards = max(0.,-sign(position.x)*callHairInertia.x);
     transformed.x += sign(position.x)*side*freeEdge*outwards*${male?'.0027':'.0066'};
     transformed.z -= back*freeEdge*abs(callHairInertia.y)*${male?'.0022':'.0048'};
   `);
 };
 m.needsUpdate=true;
}

export function createCallLifeRig(armature,eyes,hair,male){
 const clock=createCallLifeClock(male);
 const head=armature.getObjectByName('Head');
 const neck=armature.getObjectByName('Neck');
 const savedH=new Quaternion(),savedN=new Quaternion(),q=new Quaternion();
 const chest=armature.getObjectByName('Spine1');
 const breathing=[chest,neck,armature.getObjectByName('LeftArm'),armature.getObjectByName('RightArm')]
   .filter(Boolean).map(bone=>({bone,rest:new Vector3()}));
 const axisEuler=new Euler(0,0,0,'YXZ'),sampleEuler=new Euler(0,0,0,'YXZ');
 const lens=new Vector3(),ray=new Vector3();
 const savedEyes=eyes.map(eye=>({eye,saved:new Quaternion(),rest:eye.quaternion.clone()}));
 const turn=(bone,pitch,yaw,roll=0)=>{if(bone)bone.quaternion.multiply(q.setFromEuler(axisEuler.set(pitch,yaw,roll,'YXZ')))};
 const zeroHair=()=>hair.value.set(0,0);
 return {
   prepare:(now,t)=>clock.prepare(now,t),cancel:()=>clock.cancel(),
   reset(){clock.reset();zeroHair()},
   draw(now,phase,view,camera,face,reduced,render,probe){
     if(!head||!neck)return render();
     const preview=sampleEuler.setFromQuaternion(head.quaternion,'YXZ');
     // Include this frame's orbit follow in the driver; unlike camera shake,
     // head/mocap motion produces physical lag in the bound hair vertices.
     const s=clock.sample(now,phase,view,preview.y,preview.x,reduced,face);
     hair.value.set(s.hairYaw,s.hairPitch);
     // Apply the already-eased breath directly to this draw. Feeding it back
     // through TalkingHead's next update misses the pre-WAV beat on slow frames.
     const expanding=s.breath>0;
     if(expanding){
       const amount=s.breath*.84/20;
       const bx=1+amount,by=1+amount*.5,bz=1+amount*3;
       for(const {bone,rest} of breathing){
         rest.copy(bone.scale);
         if(bone===chest)bone.scale.set(rest.x*bx,rest.y*by,rest.z*bz);
         else bone.scale.set(rest.x/bx,rest.y/by,rest.z/bz);
       }
     }
     const turned=!reduced;
     let aimed=false;
     try{
       if(turned){
         savedH.copy(head.quaternion);savedN.copy(neck.quaternion);
         const pitch=-s.headPitch+s.idlePitch,yaw=s.headYaw+s.idleYaw;
         turn(neck,pitch*.22,yaw*.28,s.idleRoll*.28);
         turn(head,pitch*.78,yaw*.72,s.idleRoll*.72);
       }
       if(s.gaze&&turned){
         for(const {eye,saved} of savedEyes)saved.copy(eye.quaternion);
         aimed=true;
         const natural=1-(face?.expression?.gaze??0);
         const ex=0.11*((face?.yaw??0)*natural+(face?.expression?.yaw??0));
         const ey=0.12*((face?.pitch??0)*natural+(face?.expression?.pitch??0));
         head.worldToLocal(lens.copy(camera.position));
         for(const {eye,rest} of savedEyes){
           ray.copy(lens).sub(eye.position);
           const y=bound(Math.atan2(ray.x,ray.z)+ex,-.53,.53);
           const x=bound(Math.atan2(-ray.y,Math.hypot(ray.x,ray.z))+ey,-.40,.37);
           eye.quaternion.copy(q.setFromEuler(axisEuler.set(x,y,0,'YXZ')));
           // Preserve the model's small per-eye roll, but not its baked forward
           // pitch (the lens solution above already provides the pitch).
           eye.quaternion.multiply(q.setFromEuler(axisEuler.set(0,0,2*rest.z,'YXZ')));
           s.eyeYaw=y;s.eyePitch=x;
         }
       }
       probe?.(s);return render();
     }finally{
       if(turned){
         head.quaternion.copy(savedH);neck.quaternion.copy(savedN);
       }
       if(aimed)for(const {eye,saved} of savedEyes)eye.quaternion.copy(saved);
       if(expanding)for(const {bone,rest} of breathing)bone.scale.copy(rest);
     }
   }
 };
}
