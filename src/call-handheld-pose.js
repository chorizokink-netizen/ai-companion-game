import {Matrix4,Quaternion,Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const finite=v=>Number.isFinite(v)?v:0;
const smooth=v=>{v=clamp(v);return v*v*(3-2*v)};
const sideNames=['Right','Left'];
const digits=['Thumb','Index','Middle','Ring','Pinky'];
const walkRoles=['walk','seat','rise'];
const channels=/^(Hips|Spine[12]?|(Left|Right)(UpLeg|Leg|Foot|ToeBase|Shoulder|Arm|ForeArm))$/;

export const handheldMotionPath=(gender,role)=>
 'anims/'+(gender==='male'?'marko':'mira')+'-rb-handheld-'+role+'.glb';

async function readMotion(gender,role,signal){
 const bare=handheldMotionPath(gender,role);
 let path=bare;
 try{path=JSON.parse(document.getElementById('boot-plan').textContent).callHandheldMotion?.[bare]??bare}catch{}
 const url=new URL(path,document.baseURI);
 const reply=await fetch(url,{signal,priority:'low'});
 if(!reply.ok)throw Error('Missing handheld motion');
 const bytes=await reply.arrayBuffer();
 if(bytes.byteLength>48_000)throw Error('Handheld motion too large');
 return (await new GLTFLoader().parseAsync(bytes,new URL('.',url).href)).animations;
}

export function handheldHandWeights(side,grip){
 side=clamp(finite(side),-1,1);grip=clamp(finite(grip));
 return [
  grip*smooth((.60-side)/1.16),
  grip*smooth((.60+side)/1.16),
 ];
}

function frameBasis(out,along,normal,across,matrix){
 along.normalize();
 normal.addScaledVector(along,-along.dot(normal)).normalize();
 across.crossVectors(normal,along);
 return out.setFromRotationMatrix(matrix.makeBasis(along,across,normal));
}

/** Add phone-contact IK and the recorded in-place lower-body motion for just
 * this draw; the dialogue/face rig keeps ownership of its original pose. */
export function createHandheldPose(armature,gender,{read=readMotion}={}){
 const byName=new Map();
 armature.traverse(bone=>byName.set(bone.name,bone));
 const head=byName.get('Head'),hips=byName.get('Hips');
 const bones=new Map();
 const remember=bone=>{
  if(bone&&!bones.has(bone))bones.set(bone,bone.quaternion.clone());
  return bone;
 };
 const get=name=>remember(byName.get(name));
 const temp=new Vector3(),across=new Vector3(),along=new Vector3(),normal=new Vector3(),middle=new Vector3(),index=new Vector3(),pinky=new Vector3();
 const matrix=new Matrix4(),native=new Quaternion(),frame=new Quaternion();
 const rig=sideNames.map((name,i)=>{
  const arm=get(name+'Arm'),elbow=get(name+'ForeArm'),hand=get(name+'Hand');
  const palm=[...['Middle','Index','Pinky'].map(digit=>byName.get(name+'Hand'+digit+1))];
  if(!arm||!elbow||!hand||palm.some(b=>!b))return null;
  palm[0].getWorldPosition(middle);palm[1].getWorldPosition(index);palm[2].getWorldPosition(pinky);
  along.copy(middle).sub(hand.getWorldPosition(temp)).normalize();
  across.copy(index).sub(pinky).normalize();
  normal.crossVectors(along,across).multiplyScalar(i?1:-1);
  hand.getWorldQuaternion(native);
  const inverse=frameBasis(frame,along,normal,across,matrix).invert().multiply(native).clone();
  const normalInHand=normal.clone().applyQuaternion(native.invert());
  const fingers=[];
  for(const [finger,digit] of digits.entries())for(let j=1;j<=3;j++){
   const bone=get(name+'Hand'+digit+j),tip=byName.get(name+'Hand'+digit+(j+1));
   if(!bone||!tip)continue;
   hand.getWorldQuaternion(native);
   normal.copy(normalInHand).applyQuaternion(native);
   along.copy(tip.getWorldPosition(middle)).sub(bone.getWorldPosition(temp)).normalize();
   across.crossVectors(along,normal).normalize();
   bone.getWorldQuaternion(native);
   const axis=across.clone().applyQuaternion(native.invert());
   fingers.push({bone,axis,angle:digit==='Thumb'?[.15,.29,.12][j-1]:(.29+finger*.055)*[1.04,1.66,1.19][j-1]});
  }
  return {arm,elbow,hand,inverse,fingers,sign:i?1:-1};
 });

 const abort=new AbortController(),clips=new Map();
 const ready=Promise.all(walkRoles.map(async role=>{
  try{
   const [clip]=await read(gender,role,abort.signal);
   if(abort.signal.aborted||!clip?.tracks.length||clip.duration<.5||clip.duration>6)return false;
   const source=new Map();
   for(const track of clip.tracks){
    const name=track.name.slice(0,-11),bone=get(name);
    if(!track.name.endsWith('.quaternion')||!channels.test(name)||!bone||source.has(name)||track.ValueTypeName!=='quaternion'||!track.validate())return false;
    source.set(name,{bone,read:track.createInterpolant(new Float32Array(4))});
   }
   const endpoint=role==='seat'?[...source.values()].map(({bone,read})=>({
    bone,delta:new Quaternion().fromArray(read.evaluate(clip.duration)).normalize(),
    saved:new Quaternion(),
  })):null;
  clips.set(role,{clip,source,endpoint});return true;
  }catch{return false}
 })).then(flags=>flags.every(Boolean));

 const q=new Quaternion(),rot=new Quaternion(),parent=new Quaternion(),pose=new Quaternion();
 const shoulder=new Vector3(),joint=new Vector3(),wrist=new Vector3(),target=new Vector3(),goal=new Vector3(),pivot=new Vector3(),dir=new Vector3(),pole=new Vector3();
 const pelvis=new Vector3(),avatarForward=new Vector3();
 const pointA=new Vector3(),pointB=new Vector3(),camPos=new Vector3(),camX=new Vector3(),camY=new Vector3(),camZ=new Vector3();
 const bodySide=new Vector3(),aimDir=new Vector3(),aimNormal=new Vector3(),camFromHead=new Vector3();
 const lower=new Vector3(0,-1,0);
 const save=()=>{
  for(const [bone,backup] of bones)backup.copy(bone.quaternion);
 };
 const restore=()=>{
  for(const [bone,backup] of bones)bone.quaternion.copy(backup);
 };
 function motion(role,t,weight){
  const capture=clips.get(role);
  if(!capture||weight<=0)return;
  for(const {bone,read} of capture.source.values()){
   q.fromArray(read.evaluate(t*capture.clip.duration)).normalize();
   rot.multiplyQuaternions(bone.quaternion,q);
   bone.quaternion.slerp(rot,weight);
  }
 }
 function orient(bone,orientation,weight=1){
  bone.parent?.getWorldQuaternion(parent);
  pose.multiplyQuaternions(parent.invert(),orientation);
  bone.quaternion.slerp(pose,weight);
 }
 function aim(bone,child,to){
  child.getWorldPosition(pointA);bone.getWorldPosition(pointB);
  pointA.sub(pointB).normalize();
  pointB.copy(to).sub(bone.getWorldPosition(temp)).normalize();
  rot.setFromUnitVectors(pointA,pointB);
  bone.getWorldQuaternion(q);
  q.premultiply(rot);
  orient(bone,q);
 }
 function solve(bundle){
  const {arm,elbow,hand}=bundle;
  const a=shoulder.distanceTo(joint),b=joint.distanceTo(wrist);
  dir.copy(goal).sub(shoulder);
  const d=clamp(dir.length(),Math.abs(a-b)+.02,a+b-.016);
  dir.normalize();
  pole.addScaledVector(dir,-pole.dot(dir)).normalize();
  const x=(a*a+d*d-b*b)/(2*d);
  joint.copy(shoulder).addScaledVector(dir,x).addScaledVector(pole,Math.sqrt(Math.max(0,a*a-x*x)));
  goal.copy(shoulder).addScaledVector(dir,d);
  aim(arm,elbow,joint);aim(elbow,hand,goal);
 }
 function lap(bundle,weight){
  if(!bundle||weight<.002)return;
  const {arm,elbow,hand}=bundle;
  arm.getWorldPosition(shoulder);elbow.getWorldPosition(joint);hand.getWorldPosition(wrist);
  bodySide.copy(shoulder).sub(pelvis).setY(0).normalize();
  target.copy(pelvis).addScaledVector(bodySide,.239).addScaledVector(avatarForward,.255);
  target.y+=.065;
  goal.copy(wrist).lerp(target,weight);
  pole.copy(lower).multiplyScalar(.82).addScaledVector(bodySide,.24).addScaledVector(avatarForward,.76);
  solve(bundle);
 }
 function contact(bundle,weight,show,regrip){
  if(!bundle||weight<.002)return;
  const {arm,elbow,hand,sign,inverse,fingers}=bundle;
  arm.getWorldPosition(shoulder);elbow.getWorldPosition(joint);hand.getWorldPosition(wrist);
  bodySide.copy(shoulder).sub(pivot).setY(0).normalize();
  // Seat the wrist to the outer underside of the phone, never over the
  // subject. For a wide shot the arm can reach its physical limit, but does
  // not visibly detach or elongate to match a virtual camera distance.
  target.copy(camPos).addScaledVector(camX,(.191-.051*regrip)*sign)
   .addScaledVector(camY,-.342+.092*regrip).addScaledVector(camZ,-.13);
  const reach=target.sub(pivot).dot(bodySide);
  target.add(pivot).addScaledVector(bodySide,Math.max(0,.202-reach));
  target.y=Math.min(target.y,pivot.y-.107-show*.013);
  goal.copy(wrist).lerp(target,weight);
  pole.copy(lower).addScaledVector(bodySide,.80).addScaledVector(camZ,-.15);
  solve(bundle);
  // Fingers curl around an upright phone; the near side of the palm mostly
  // points inwards and the wrist does not spin with slight camera drift.
  aimDir.copy(camY).addScaledVector(camZ,.22).addScaledVector(camX,-sign*.10);
  aimNormal.copy(camX).multiplyScalar(-sign).addScaledVector(camZ,.21);
  frameBasis(q,aimDir,aimNormal,across,matrix).multiply(inverse);
  orient(hand,q,.76*weight);
  for(const {bone,axis,angle} of fingers){
   rot.setFromAxisAngle(axis,angle*weight);
   bone.quaternion.multiply(rot);
  }
 }
 function drawHandheld(state,camera,draw){
  if(!state||!camera||!head||!hips)return draw();
  const activity=clamp(finite(state.armActivity??1));
  const side=clamp(finite(state.side),-1,1),grip=clamp(finite(state.grip))*activity,seat=clamp(finite(state.seat));
  const stride=clamp(finite(state.stride)),phase=finite(state.stridePhase),show=clamp(finite(state.show)),regrip=clamp(finite(state.regrip));
  const wide=clamp(finite(state.wide));
  if(grip<.002&&seat<.002&&stride<.002)return draw();
  if(state.stage==='held'&&seat===1&&activity===0&&stride===0&&wide===0){
   // A resting seated caller always uses the same authored last key.
   // Preserve only bones this clip touches, not the idle finger/IK channels.
   const endpoint=clips.get('seat')?.endpoint;
   if(!endpoint)return draw();
   for(const {bone,delta,saved} of endpoint){
    saved.copy(bone.quaternion);bone.quaternion.multiply(delta);
   }
   try{return draw();}
   finally{for(const {bone,saved} of endpoint)bone.quaternion.copy(saved);}
  }
  save();
  try{
   motion('walk',((phase%1)+1)%1,stride*(1-seat));
   if(seat>.002){
    const isRising=state.rising??['stand','standing','rise','standing-up'].includes(state.stage);
    const useRise=isRising&&clips.has('rise');
    if(useRise){
     const w=smooth((1-seat)/.19);
     motion('seat',seat,1-w);
     motion('rise',1-seat,w*smooth(seat/.18));
    }else motion('seat',seat,1);
   }
   let safeGrip=0;
   if(grip>.002){
    camera.getWorldPosition(camPos);camera.getWorldQuaternion(q);
    camX.set(1,0,0).applyQuaternion(q);camY.set(0,1,0).applyQuaternion(q);camZ.set(0,0,1).applyQuaternion(q);
    head.getWorldPosition(pivot);camFromHead.copy(camPos).sub(pivot);
    // During outward camera turns hide the hand rather than reaching
    // through the face for an off-axis optical position.
    const facing=camFromHead.normalize().dot(camZ);
    safeGrip=grip*(1-smooth((.38-facing)/.36))*(1-.80*smooth((wide-.18)/.57)*(1-regrip));
   }
   const lapWeight=Math.max(activity,clamp(finite(state.wide))*.8);
   if(seat>.002&&lapWeight>.002){
    hips.getWorldPosition(pelvis);armature.getWorldQuaternion(q);
    avatarForward.set(0,0,1).applyQuaternion(q);
   }
   for(let i=0;i<2;i++){
    const hold=safeGrip*smooth((.60+(i?side:-side))/1.16);
    lap(rig[i],seat*(1-hold)*.84*lapWeight);
    contact(rig[i],hold,show,regrip);
   }
   return draw();
  }finally{restore()}
 }
 drawHandheld.ready=ready;
 drawHandheld.dispose=()=>abort.abort();
 return drawHandheld;
}
