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
 const eyes=['LeftEye','RightEye'].map(name=>byName.get(name));
 const bones=new Map();
 const remember=bone=>{
  if(bone&&!bones.has(bone))bones.set(bone,bone.quaternion.clone());
  return bone;
 };
 const get=name=>remember(byName.get(name));
 const temp=new Vector3(),across=new Vector3(),along=new Vector3(),normal=new Vector3(),middle=new Vector3(),index=new Vector3(),pinky=new Vector3();
 const matrix=new Matrix4(),native=new Quaternion(),frame=new Quaternion();
 const rig=sideNames.map((name,i)=>{
  const clavicle=get(name+'Shoulder'),arm=get(name+'Arm'),elbow=get(name+'ForeArm'),hand=get(name+'Hand');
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
  const sign=i?1:-1;
  // Hand bind frames differ even between the two hands of the same model.
  // Define the phone in hand-local space once; neither camera nor wrist is
  // allowed to acquire a separate motion after the contact solve.
  const mount=frameBasis(frame,along.set(-.12*sign,.88,.40),normal.set(-sign,.12,.19),across,matrix).multiply(inverse).clone();
  const handToLens=mount.clone().invert();
  const lensToWrist=new Vector3(.075*sign,-.155,-.139);
  return {clavicle,arm,elbow,hand,mount,handToLens,lensToWrist,fingers,sign,inverse,
    lens:new Vector3(),rotation:new Quaternion()};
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
   clips.set(role,{clip,source});return true;
  }catch{return false}
 })).then(flags=>flags.every(Boolean));

 const q=new Quaternion(),rot=new Quaternion(),parent=new Quaternion(),pose=new Quaternion();
 const shoulder=new Vector3(),joint=new Vector3(),wrist=new Vector3(),target=new Vector3(),goal=new Vector3(),dir=new Vector3(),pole=new Vector3();
 const pelvis=new Vector3(),avatarForward=new Vector3(),eyeCenter=new Vector3();
 const pointA=new Vector3(),pointB=new Vector3(),camPos=new Vector3(),camRot=new Quaternion();
 const bodySide=new Vector3(),aimDir=new Vector3(),aimNormal=new Vector3(),solution=new Vector3();
 const solutionRot=new Quaternion();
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
 function relax(bundle,seat,stride,phase){
  if(!bundle)return;
  const {arm,elbow,hand,sign}=bundle;
  arm.getWorldPosition(shoulder);elbow.getWorldPosition(joint);hand.getWorldPosition(wrist);
  bodySide.copy(shoulder).sub(pelvis).setY(0).normalize();
  // Elbow hangs under the shoulder. The forearm swings close to the side
  // with the opposite foot, rather than inheriting the A-pose from body IK.
  const swing=Math.sin(phase*Math.PI*2)*stride*sign;
  const a=shoulder.distanceTo(joint),b=joint.distanceTo(wrist);
  target.copy(shoulder).addScaledVector(lower,(a+b)*.935)
   .addScaledVector(avatarForward,.062+.070*swing).addScaledVector(bodySide,.016);
  goal.copy(pelvis).addScaledVector(bodySide,.168).addScaledVector(avatarForward,.311);
  goal.y+=.078;
  goal.lerpVectors(target,goal,seat);
  pole.copy(lower).addScaledVector(bodySide,.44).addScaledVector(avatarForward,-.25+.60*seat);
  solve(bundle);
  // Palm turns toward thigh when sitting, fingers relaxing forward/down.
  aimDir.copy(avatarForward).multiplyScalar(seat).addScaledVector(lower,1-.94*seat);
  aimNormal.copy(bodySide).multiplyScalar(-1+seat).addScaledVector(lower,seat);
  frameBasis(q,aimDir,aimNormal,across,matrix).multiply(bundle.inverse);
  orient(hand,q,.86);
  for(const {bone,axis,angle} of bundle.fingers){
   rot.setFromAxisAngle(axis,angle*(.26+.13*seat));
   bone.quaternion.multiply(rot);
  }
 }
 function contact(bundle,weight){
  if(!bundle||weight<.002)return;
  const {arm,elbow,hand,mount,lensToWrist,handToLens,fingers}=bundle;
  arm.getWorldPosition(shoulder);elbow.getWorldPosition(joint);hand.getWorldPosition(wrist);
  bodySide.copy(shoulder).sub(pelvis).setY(0).normalize();
  target.copy(lensToWrist).applyQuaternion(camRot).add(camPos);
  goal.copy(wrist).lerp(target,weight);
  pole.copy(lower).addScaledVector(bodySide,.35).addScaledVector(avatarForward,-.08);
  solve(bundle);
  orient(hand,q.copy(camRot).multiply(mount),weight);
  for(const {bone,axis,angle} of fingers){
   rot.setFromAxisAngle(axis,angle*.76*weight);
   bone.quaternion.multiply(rot);
  }
  hand.getWorldQuaternion(bundle.rotation).multiply(handToLens);
  hand.getWorldPosition(bundle.lens).sub(temp.copy(lensToWrist).applyQuaternion(bundle.rotation));
 }
 function drawHandheld(state,camera,draw,follow,record){
  if(!state||!camera||!head||!hips)return draw();
  const side=clamp(finite(state.side),-1,1),grip=clamp(finite(state.grip)),seat=clamp(finite(state.seat));
  const stride=clamp(finite(state.stride)),phase=finite(state.stridePhase);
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
   if(follow&&eyes.every(Boolean)){
    eyes[0].getWorldPosition(eyeCenter).lerp(eyes[1].getWorldPosition(temp),.5);
    follow(eyeCenter,state);
   }
   hips.getWorldPosition(pelvis);armature.getWorldQuaternion(q);
   avatarForward.set(0,0,1).applyQuaternion(q);
   camPos.copy(camera.position);camRot.copy(camera.quaternion);
   // Both hands can take the same phone during a transfer. For most of the
   // shot contact is exactly 100%, including the wide and outward views.
   const carrier=smooth((side+.32)/.64);
   const weights=[grip*(1-smooth((side-.03)/.74)),grip*smooth((side+.77)/.74)];
   for(let i=0;i<2;i++){
    const bundle=rig[i];
    // Protract the shoulder slightly as the supporting arm reaches, without
    // scaling or sliding any bone. The free shoulder retains the walk clip.
    if(bundle?.clavicle&&weights[i]>.002){
     bundle.arm.getWorldPosition(goal).addScaledVector(avatarForward,(.017+.061*clamp(finite(state.wide)))*weights[i]);
     aim(bundle.clavicle,bundle.arm,goal);
    }
    relax(bundle,seat,stride,phase);
    contact(rig[i],weights[i]);
   }
   const mounted=grip*(1-clamp(finite(state.dock)));
   if(mounted>.002&&rig.every(Boolean)){
    if(carrier<.002||carrier>.998){
     const held=rig[carrier<.5?0:1];
     solution.copy(held.lens);solutionRot.copy(held.rotation);
    }else{
     solution.lerpVectors(rig[0].lens,rig[1].lens,carrier);
     solutionRot.copy(rig[0].rotation).slerp(rig[1].rotation,carrier);
    }
    camera.position.lerp(solution,mounted);
    camera.quaternion.slerp(solutionRot,mounted);
    camera.updateMatrixWorld(true);
   }
   if(record)record({mount:mounted,carrier:mounted>.002?(carrier<.002?'right':carrier>.998?'left':'both'):'table',
    wrists:rig.map(hand=>hand?.hand.getWorldPosition(temp).toArray()),
    mountedLenses:mounted>.002?rig.map((hand,i)=>weights[i]>.002?hand?.lens.toArray():null):null,
    head:head.getWorldPosition(temp).toArray(),shoulders:rig.map(hand=>hand?.arm.getWorldPosition(temp).toArray())});
   return draw();
  }finally{restore()}
 }
 drawHandheld.ready=ready;
 drawHandheld.dispose=()=>abort.abort();
 return drawHandheld;
}
