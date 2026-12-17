import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Object3D,PerspectiveCamera,Quaternion,Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createHandheldPose,handheldHandWeights,handheldMotionPath} from './call-handheld-pose.js';
import {createHandheldCamera,sampleHandheld} from './call-handheld.js';
import {HANDHELD_ROOM_LAYOUT} from './call-handheld-room.js';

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
 test(cast+': optical transform is held by the proper wrist, with stride and real tabletop release',async()=>{
  const rig=await loadRig(cast),draw=createHandheldPose(rig,gender,{read:loadClips});
  assert.equal(await draw.ready,true);
  const eyes=at(rig,'LeftEye').lerp(at(rig,'RightEye'),.5),camera=new PerspectiveCamera(17,390/844,.08,30);
  const layout=HANDHELD_ROOM_LAYOUT[gender];
  const lens=createHandheldCamera(camera,eyes,eyes.clone().add(v(0,-.17,0)),2.38);
  const frame=(scenario,t,view)=>{
   const state=sampleHandheld(scenario,t,layout);
   rig.position.set(state.x,state.y,state.z);
   let mount,result;
   lens(state,{seconds:t,spatial:true,view,probe:f=>{result=f}},follow=>draw(state,camera,()=>{},follow,m=>{mount=m}));
   return {...result,...mount};
  };
  for(const [scenario,t,side] of [['grip',1,0],['grip',5.8,1],['grip',10,0],['distance',2.65,0],['distance',6.6,0],['walk',4.3,0],['walk',5,0],['show',6,0]]){
   const f=frame(scenario,t);
   const wrist=new Vector3().fromArray(f.wrists[side]),lensPoint=new Vector3().fromArray(f.camera);
   assert.equal(f.carrier,side?'left':'right');
   assert.equal(f.mount,1);
   assert.ok(lensPoint.distanceTo(new Vector3().fromArray(f.mountedLenses[side]))<1e-8);
   assert.ok(Math.abs(lensPoint.distanceTo(wrist)-Math.hypot(.075,.155,.139))<1e-8);
  }
  const swapFrames=Array.from({length:41},(_,i)=>frame('grip',2.2+i*.05));
  assert.ok(swapFrames.some(f=>f.carrier==='both'&&f.mountedLenses.every(Boolean)));
  for(let i=1;i<swapFrames.length;i++)assert.ok(new Vector3().fromArray(swapFrames[i].camera).distanceTo(new Vector3().fromArray(swapFrames[i-1].camera))<.035,'phone jumped during transfer');
  const near=frame('distance',2.65),wide=frame('distance',6.6);
  assert.ok(wide.widthDistance-near.widthDistance>.15,`wide shot collapsed to the close-up: ${wide.widthDistance} vs ${near.widthDistance}; ${wide.camera} vs ${near.camera}`);
  const parked=frame('table',4,{yaw:25,pitch:4});
  assert.deepEqual(parked.camera,layout.table);
  assert.equal(parked.mount,0);
  assert.ok(parked.wrists.every(wrist=>wrist[1]<parked.shoulders[0][1]-.20));
  const first=frame('walk',4.3),second=frame('walk',4.49);
  assert.ok(new Vector3().fromArray(first.head).distanceTo(new Vector3().fromArray(second.head))>.025);
  assert.ok(new Vector3().fromArray(first.shoulders[0]).distanceTo(new Vector3().fromArray(second.shoulders[0]))>.025);
  assert.ok(new Vector3().fromArray(first.wrists[0]).distanceTo(new Vector3().fromArray(second.wrists[0]))>.025);
  const freeArm=second.wrists[1],freeShoulder=second.shoulders[1];
  assert.ok(Math.abs(freeArm[0]-freeShoulder[0])<.09&&freeArm[1]<freeShoulder[1]-.40,'free arm spread sideways');
  draw.dispose();
 });

}
