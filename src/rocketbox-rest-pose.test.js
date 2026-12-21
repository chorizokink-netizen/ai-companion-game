import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Bone,Vector3} from 'three';
import {createRocketboxRestPose} from './rocketbox-rest-pose.js';

// Read actual exported node transforms without decoding geometry or textures.
function readRig(name){
 const bytes=readFileSync(new URL('../public/avatars/'+name+'-rb.glb',import.meta.url));
 const gltf=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
 const objects=gltf.nodes.map(node=>{
   const bone=new Bone();
   bone.name=node.name??'';
   if(node.translation)bone.position.fromArray(node.translation);
   if(node.rotation)bone.quaternion.fromArray(node.rotation);
   if(node.scale)bone.scale.fromArray(node.scale);
   return bone;
 });
 for(const [index,node] of gltf.nodes.entries())
   for(const child of node.children??[])objects[index].add(objects[child]);
 const armature=objects.find(o=>o.name==='Armature');
 assert(armature?.getObjectByName('Hips'));
 return armature;
}

for(const [name,gender] of [['mira','female'],['marko','male']])test(name+' real rig drops both elbows while keeping a mild forward bend',()=>{
 const rig=readRig(name);
 const point=new Vector3(),median=new Vector3();
 const poses=['Left','Right'].map(side=>['Arm','ForeArm','Hand'].map(part=>rig.getObjectByName(side+part)));
 const relaxation=createRocketboxRestPose(rig,gender);
 const original=poses.flat().map(bone=>bone.quaternion.toArray());
 assert.throws(()=>relaxation(()=>{
   for(const [arm,elbow,hand] of poses){
     const upper=elbow.getWorldPosition(point).sub(arm.getWorldPosition(median)).normalize();
     assert(upper.y<-.96&&Math.abs(upper.x)>.15&&Math.abs(upper.x)<.26,upper.toArray());
     const lower=hand.getWorldPosition(median).sub(elbow.getWorldPosition(new Vector3())).normalize();
     assert(lower.y<-.95&&lower.z>.15&&lower.z<.29,lower.toArray());
   }
   throw Error('intentional render error');
 }),/intentional render error/);
 assert.deepEqual(poses.flat().map(bone=>bone.quaternion.toArray()),original);
});
