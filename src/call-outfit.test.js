import test from 'node:test';
import assert from 'node:assert/strict';
import {Bone,BufferGeometry,Float32BufferAttribute,Group,MeshBasicMaterial,Scene,Skeleton,SkinnedMesh,Uint16BufferAttribute,Vector3} from 'three';
import {createCallOutfitStage} from './call-outfit.js';

function rig(name='Spine',offset=0){
  const scene=new Scene(),root=new Group(),bone=new Bone();
  bone.name=name;bone.position.y=offset;root.add(bone);scene.add(root);
  const geo=new BufferGeometry()
    .setAttribute('position',new Float32BufferAttribute([0,1,0,1,1,0,0,0,0],3))
    .setAttribute('skinWeight',new Float32BufferAttribute([1,0,0,0,1,0,0,0,1,0,0,0],4))
    .setAttribute('skinIndex',new Uint16BufferAttribute([0,0,0,0,0,0,0,0,0,0,0,0],4));
  const mesh=new SkinnedMesh(geo,new MeshBasicMaterial());mesh.name='Top';
  root.add(mesh);scene.updateMatrixWorld(true);mesh.bind(new Skeleton([bone]));
  return {scene,armature:root,mesh,bone};
}
const top={id:'fixture',path:'embedded.glb',replaces:['Top']};
const fail={id:'invalid',path:'invalid.glb',replaces:['Top']};

test('separate top follows existing bones, leaves base intact on invalid input and restores original',async()=>{
  const base=rig(),over=rig(),incompatible=rig('Spine',.25),status=[];
  const stage=createCallOutfitStage({...base,load:async path=>path===top.path?over:incompatible});
  await stage.set(top,value=>status.push(value));
  assert.equal(base.scene.children.length,2);
  assert.equal(base.mesh.visible,false);
  assert.equal(over.mesh.skeleton.bones[0],base.bone);
  assert.notEqual(over.mesh.skeleton.bones[0],over.bone);
  base.bone.position.y=.4;base.scene.updateMatrixWorld(true);
  assert.ok(Math.abs(over.mesh.applyBoneTransform(0,new Vector3(0,1,0)).y-1.4)<.001);
  await stage.set(fail,value=>status.push(value));
  assert.equal(base.scene.children.length,2);
  assert.equal(base.mesh.visible,false);
  assert.deepEqual(status.map(x=>[x.status,x.id]),[['loading',null],['ready','fixture'],['loading','fixture'],['error','fixture']]);
  await stage.set(null);
  assert.equal(base.scene.children.length,1);
  assert.equal(base.mesh.visible,true);
  stage.dispose();
});

test('superseded garment response cannot hide the default top',async()=>{
  const base=rig(),over=rig();
  let deliver;
  const stage=createCallOutfitStage({...base,load:()=>new Promise(resolve=>{deliver=resolve;})});
  const pending=stage.set(top);
  await stage.set(null);
  deliver(over);
  await pending;
  assert.equal(base.scene.children.length,1);
  assert.equal(base.mesh.visible,true);
  stage.dispose();
});
