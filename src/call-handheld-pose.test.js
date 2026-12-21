import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {AnimationClip,Bone,Group,Object3D,PerspectiveCamera,Quaternion,QuaternionKeyframeTrack,Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createHandheldPose,handheldHandWeights,handheldMotionPath} from './call-handheld-pose.js';

const file=path=>fs.readFile(new URL('../'+path,import.meta.url));
const json=async path=>JSON.parse(await file(path));
const audit=await json('assets-src/talkinghead/handheld/audit.json');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const v=(x,y,z)=>new Vector3(x,y,z);
const slot=(armature,node)=>armature.getObjectByName(node);
const at=(armature,node)=>slot(armature,node).getWorldPosition(new Vector3());

async function loadRig(cast){
 const raw=await file('public/avatars/'+cast+'-rb.glb');
 const gltf=JSON.parse(raw.subarray(20,20+raw.readUInt32LE(12)));
 const neutral=await json('assets-src/talkinghead/idle/'+cast+'-neutral-call.json');
 const nodes=gltf.nodes.map(data=>{
  const node=new Object3D();node.name=data.name??'';
  if(data.translation)node.position.fromArray(data.translation);
  if(data.rotation)node.quaternion.fromArray(data.rotation);
  if(data.scale)node.scale.fromArray(data.scale);
  if(data.matrix){node.matrix.fromArray(data.matrix);node.matrix.decompose(node.position,node.quaternion,node.scale)}
  if(neutral[node.name])node.quaternion.fromArray(neutral[node.name]);
  return node;
 });
 gltf.nodes.forEach(({children},index)=>{for(const child of children??[])nodes[index].add(nodes[child])});
 return nodes.find(x=>x.name==='Armature');
}
async function loadClips(gender,role){
 const bytes=await file('public/'+handheldMotionPath(gender,role));
 return (await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,'')).animations;
}
test('regrip has overlapping hands, stable endpoints, and no contact when parked',()=>{
 assert.deepEqual(handheldHandWeights(-1,1),[1,0]);
 assert.deepEqual(handheldHandWeights(1,1),[0,1]);
 assert.ok(handheldHandWeights(0,1).every(w=>w>.5&&w<.55));
 assert.deepEqual(handheldHandWeights(0,0),[0,0]);
});
for(const [cast,gender] of [['mira','female'],['marko','male']]){
 test(cast+': pinned optical-camera locomotion has damped 24Hz motion, loop closure and constrained tracks',async()=>{
  for(const key of ['walk','seat','rise']){
   const {clipSHA256,frames,channels}=audit[cast][key];
   const bytes=await file('public/'+handheldMotionPath(gender,key));
   assert.ok(bytes.byteLength<23000);
   assert.equal(digest(bytes),clipSHA256);
   const [clip]=await loadClips(gender,key);
   assert.equal(clip.tracks.length,channels.length);
   for(const track of clip.tracks){
    assert.equal(track.times.length,frames);
    assert.equal(track.ValueTypeName,'quaternion');
    const first=new Quaternion().fromArray(track.values).normalize(),last=new Quaternion().fromArray(track.values,track.values.length-4).normalize();
    if(key==='walk')assert.ok(first.angleTo(last)<.0008);
    if(key==='seat')assert.ok(first.angleTo(new Quaternion())<.0008);
    if(/Head|Neck/.test(track.name))assert.fail('Mocap cannot drive facial gaze');
   }
  }
 });
 test(cast+': camera-side IK leaves the face clear and physical limb lengths unchanged',async()=>{
  const rig=await loadRig(cast);
  const draw=createHandheldPose(rig,gender,{read:loadClips});
  assert.equal(await draw.ready,true);
  const camera=new PerspectiveCamera(66,390/844,.08,30);
  const eyes=at(rig,'LeftEye').lerp(at(rig,'RightEye'),.5);
  const neutralArm=at(rig,'RightArm'),neutralWrist=at(rig,'RightHand');
  const length=neutralArm.distanceTo(at(rig,'RightForeArm'));
  const childLength=neutralWrist.distanceTo(at(rig,'RightForeArm'));
  const faceBoxFrom=eyes.clone().add(v(0,-.055,.043));
  let minimum=Infinity;
  for(const x of [-.20,0,.20])for(const y of [-.30,0,.13])for(const dz of [.38,.60,.87])
   for(const side of [-1,-.5,0,.5,1]){
    camera.position.copy(eyes).add(v(x,y,dz));camera.lookAt(eyes.clone().add(v(0,-.052,0)));camera.updateMatrixWorld(true);
    draw({side,grip:1},camera,()=>{
     const hand=at(rig,'RightHand'),elbow=at(rig,'RightForeArm');
     assert.ok(Math.abs(at(rig,'RightArm').distanceTo(elbow)-length)<1e-6);
     assert.ok(Math.abs(hand.distanceTo(elbow)-childLength)<1e-6);
     const face=faceBoxFrom.clone().project(camera);
     for(const side of ['Right','Left']){
      for(const finger of ['Hand','HandMiddle3','HandIndex3','HandThumb3','HandRing3','HandPinky3']){
       const contact=at(rig,side+finger);
       minimum=Math.min(minimum,contact.distanceTo(faceBoxFrom));
       const p=contact.project(camera);
       assert.ok(p.y<face.y-.18||Math.abs(p.x-face.x)>.30||p.z>1||p.z< -1,
        `${cast} ${side} ${finger} occludes face at camera (${x},${y},${dz}): (${p.x},${p.y})`);
      }
     }
    });
    assert.ok(at(rig,'RightHand').distanceTo(neutralWrist)<1e-6);
   }
  assert.ok(minimum>.16,'hand too close to face: '+minimum);
  assert.throws(()=>draw({side:1,grip:1},camera,()=>{throw Error('draw aborted')}),/draw aborted/);
  assert.ok(at(rig,'RightHand').distanceTo(neutralWrist)<1e-6);
  draw.dispose();
 });
 test(cast+': stand, seated pose and stride actually articulate recorded lower body',async()=>{
  const rig=await loadRig(cast);
  const draw=createHandheldPose(rig,gender,{read:loadClips});
  assert.equal(await draw.ready,true);
  const camera=new PerspectiveCamera(66,390/844,.08,30);
  const neutralKnee=at(rig,'RightLeg'),neutralAnkle=at(rig,'RightFoot');
  const originalElbows=['Left','Right'].map(side=>at(rig,side+'ForeArm'));
  draw({seat:1,stage:'seated'},camera,()=>{
   const knee=at(rig,'RightLeg'),ankle=at(rig,'RightFoot');
   assert.ok(knee.z>neutralKnee.z+.22,`knee did not bend forward: ${knee.toArray()}`);
   assert.ok(ankle.y>neutralAnkle.y+.19,`ankle did not follow bend: ${ankle.toArray()}`);
   for(const [i,side] of ['Left','Right'].entries()){
    const elbow=at(rig,side+'ForeArm'),hand=at(rig,side+'Hand');
    assert.ok(elbow.z>originalElbows[i].z+.038,'elbow must clear the seat back');
    assert.ok(hand.y>at(rig,'Hips').y-.05,'released hand should rest near the lap');
   }
  });
  const footsteps=[];
  for(const stridePhase of [.05,.25,.5,.75])draw({stride:1,stridePhase},camera,()=>footsteps.push(at(rig,'RightFoot')));
  assert.ok(footsteps[0].distanceTo(footsteps[2])>.13);
  assert.ok(footsteps[1].distanceTo(footsteps[3])>.13);
  draw({seat:.45,stage:'stand'},camera,()=>assert.ok(at(rig,'RightLeg').distanceTo(neutralKnee)>.04));
  assert.ok(at(rig,'RightFoot').distanceTo(neutralAnkle)<1e-6);
  draw.dispose();
 });
}

test('Quiet seated fast path preserves the exact authored delta and restores the rig',async()=>{
 const armature=new Group(),camera=new PerspectiveCamera();
 const hips=new Bone(),head=new Bone();
 hips.name='Hips';head.name='Head';armature.add(hips);hips.add(head);
 const base=new Quaternion().setFromAxisAngle(new Vector3(1,0,0),.24);
 const end=new Quaternion().setFromAxisAngle(new Vector3(0,0,1),.3);
 hips.quaternion.copy(base);
 const clip=new AnimationClip('sitting',1,[new QuaternionKeyframeTrack('Hips.quaternion',[0,1],[0,0,0,1,...end.toArray()])]);
 const draw=createHandheldPose(armature,'female',{read:async()=>[clip]});
 assert(await draw.ready);
 const seated={grip:1,armActivity:0,seat:1,stride:0,wide:0};
 const rest=draw({...seated,stage:'held'},camera,()=>hips.quaternion.clone());
 const animated=draw({...seated,stage:'seated'},camera,()=>hips.quaternion.clone());
 assert(rest.angleTo(base.clone().multiply(end))<.000001);
 assert(rest.angleTo(animated)<.000001);
 assert(hips.quaternion.angleTo(base)<.000001);
 assert.throws(()=>draw({...seated,stage:'held'},camera,()=>{throw Error('draw failed');}),/draw failed/);
 assert(hips.quaternion.angleTo(base)<.000001);
 draw.dispose();
});
