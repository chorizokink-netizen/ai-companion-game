import {Quaternion} from 'three';
import {createRocketboxRestPose} from './rocketbox-rest-pose.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

export const mocapRoles=Object.freeze(['idle','talking','listening','nod','shrug']);
export const mocapPath=(gender,role)=>'anims/'+(gender==='male'?'marko':'mira')+'-rb-mocap-'+role+'.glb';
export const mocapPaths=['female','male'].flatMap(gender=>mocapRoles.map(role=>mocapPath(gender,role)));

export function createMocapSchedule(random=Math.random){
 let speakingSince=null,lastGesture=-Infinity,nextGap=9000,nodAt=-Infinity,slowNod=false;
 return {
   nod(now,slow=false){nodAt=now;slowNod=slow;},
   sample(now,phase,canGesture=true){
     const speaking=phase==='speaking',listening=phase==='listening';
     if(speaking) speakingSince??=now;else speakingSince=null;
     const base=speaking?'talking':listening?'listening':'idle';
     if(listening&&now-nodAt<=1000&&now-lastGesture>1200){
       nodAt=-Infinity;return {base,accent:'nod',...(slowNod?{slow:true}:{})};
     }
     if(!listening)nodAt=-Infinity;
     if(canGesture&&speaking&&now-speakingSince>=2200&&now-lastGesture>=nextGap){
       lastGesture=now;nextGap=9000+1000*random();
       return {base,accent:'shrug'};
     }
     return {base,accent:null};
   }
 };
}

function clipUrl(gender,role){
 const file=mocapPath(gender,role);
 let paths;try{paths=JSON.parse(document.getElementById('boot-plan').textContent).callMocap}catch{}
 return new URL(paths?.[file]??file,document.baseURI);
}
async function loadClip(gender,role,signal){
 const url=clipUrl(gender,role);
 const res=await fetch(url,{signal,priority:role==='idle'?'auto':'low'});
 if(!res.ok)throw Error('Motion capture unavailable');
 const bytes=await res.arrayBuffer();
 if(bytes.byteLength>150_000)throw Error('Oversized motion clip');
 return (await new GLTFLoader().parseAsync(bytes,new URL('.',url).href)).animations;
}
const allowed=/^(?:Hips|Spine[12]?|Neck|Head|(?:Left|Right)(?:Shoulder|Arm|ForeArm|Hand(?:(?:Thumb|Index|Middle|Ring|Pinky)[123])?))$/;
const trimHands=/^(?:Left|Right)(?:Shoulder|Arm|ForeArm|Hand)/;
const ease=t=>{t=Math.min(1,Math.max(0,t));return t*t*(3-2*t);};

/** Deltas are Blender-baked around the call stance; avoid mutating the
 * engine pose that owns eye aim, speech, and head state across draws. */
export function bindMocap(armature,role,animations){
 const [clip]=animations;
 if(animations.length!==1||!clip?.tracks.length||clip.duration<.35||clip.duration>40)throw Error('Invalid motion capture clip');
 const tracks=[],used=new Set();
 for(const entry of clip.tracks){
   const name=entry.name.slice(0,-11);
   const bone=armature.getObjectByName(name);
   if(!entry.name.endsWith('.quaternion')||!allowed.test(name)||!bone?.isObject3D||
      used.has(name)||entry.ValueTypeName!=='quaternion'||!entry.validate())throw Error('Invalid motion bone: '+entry.name);
   used.add(name);
   // The talking loop may contain ordinary speech arm motion; bounded
   // hand gestures instead come exclusively from the one-shot capture.
   if(role==='talking'&&trimHands.test(name))continue;
   if(role==='nod'&&!['Neck','Head'].includes(name))continue;
   tracks.push({bone,read:entry.createInterpolant(new Float32Array(4))});
 }
 if(!tracks.length)throw Error('Empty motion capture binding');
 return {tracks,duration:clip.duration};
}

export function createCallMocap({armature,gender,read=loadClip,onPose,reduced=()=>false}){
 const scope=new AbortController(),clips=new Map(),saved=new Map(),scratch=new Quaternion();
 const schedule=createMocapSchedule();
 const relaxedPose=createRocketboxRestPose(armature,gender);
 let current=null,previous=null,one=null,nextAccent=null,baseStarted=0;
 const weights={idle:.75,listening:.78,talking:.70,nod:.83,shrug:.80};
 function warm(role){
   if(clips.has(role))return;
   clips.set(role,null);
   void read(gender,role,scope.signal).then(data=>{
     if(!scope.signal.aborted)clips.set(role,bindMocap(armature,role,data));
   }).catch(()=>{});
 }
 warm('idle');
 function step(now,phase,enabled=true){
   if(!enabled||reduced()){one=null;nextAccent=null;return;}
   if(phase==='speaking')warm('shrug');
   else if(phase==='listening')warm('nod');
   const {base,accent,slow}=schedule.sample(now,phase,clips.get('shrug')!=null);
   warm(base);
   const want=clips.get(base)?base:current?.role??(clips.get('idle')?'idle':null);
   if(want&&current?.role!==want){
     previous=current;current={role:want,at:now,clip:clips.get(want)};baseStarted=now;
   }
   if(previous&&now-baseStarted>=350)previous=null;
   if(accent&&clips.get(accent))nextAccent={role:accent,slow};
   if(nextAccent){
     one={...nextAccent,at:now,clip:clips.get(nextAccent.role),release:null,speed:nextAccent.slow?.72:1};nextAccent=null;
   }
   if(one){
     const invalid=one.role==='shrug'?phase!=='speaking':phase!=='listening';
     if(invalid)one.release??=now;
     if((now-one.at)*one.speed>=one.clip.duration*1000||one.release!==null&&now-one.release>=140)one=null;
   }
 }
 function apply(item,seconds,weight){
   if(!item||weight<=0)return;
   for(const {bone,read} of item.clip.tracks){
     if(!saved.has(bone))saved.set(bone,bone.quaternion.clone());
     scratch.fromArray(read.evaluate(seconds)).normalize();
     scratch.multiplyQuaternions(bone.quaternion,scratch);
     // Keep the resting silhouette relaxed, but let the short speaking
     // gesture retain its full range.
     const idleArm=(item.role==='idle'||item.role==='listening')&&trimHands.test(bone.name);
     bone.quaternion.slerp(scratch,weight*weights[item.role]*(idleArm?.28:1));
   }
 }
 function drawMotion(now,render,enabled){
   if(!enabled||reduced()){onPose?.(null);return render();}
   const blend=ease((now-baseStarted)/350);
   const loopTime=item=>((now-item.at)/1000)%item.clip.duration;
   try{
     if(previous)apply(previous,loopTime(previous),1-blend);
     if(current)apply(current,loopTime(current),blend);
     if(one&&!(one.release!==null&&now-one.release>=140)){
       const age=(now-one.at)*one.speed/1000;
       const w=(one.role==='nod'?(one.slow?.39:.44):1)*ease(age/.24)*ease((one.clip.duration-age)/.34)*
         (one.release===null?1:1-ease((now-one.release)/140));
       // Freeze the outgoing hand pose and dissolve it when speech stops;
       // do not advance an authored gesture while the other person talks.
       const t=one.release===null?age:(one.release-one.at)*one.speed/1000;
       apply(one,t,w);
     }
     onPose?.(current?{base:current.role,accent:one?.release===null?one.role:null,...(one?.release===null&&one.slow?{slow:true}:{})}:null);
     return render();
   }finally{
     for(const [bone,q] of saved)bone.quaternion.copy(q);
     saved.clear();
   }
 }
 function draw(now,render,enabled=true){
   return relaxedPose(()=>drawMotion(now,render,enabled));
 }
 return {step,draw,nod:(now,slow)=>{warm('nod');schedule.nod(now,slow);},dispose:()=>scope.abort()};
}
