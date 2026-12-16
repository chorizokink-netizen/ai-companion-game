import assert from 'node:assert/strict';
import test from 'node:test';
import {Bone,BoxGeometry,Group,Mesh,MeshStandardMaterial,Vector3} from 'three';
import {callHairRestInverse,createCallHairStage} from './call-hair.js';
import {callHairstyles} from './call-hair-catalog.js';

const mesh=()=>new Mesh(new BoxGeometry(),new MeshStandardMaterial());
const style=id=>({id,path:id,replaces:['base','lining']});
function rig(load){
 const armature=new Group(),head=new Bone(),base=mesh(),lining=mesh();
 Object.assign(head,{name:'Head'});base.name='base';lining.name='lining';lining.visible=false;
 head.position.y=1.5;
 armature.add(head,base,lining);
 const stage=createCallHairStage({head,armature,inverseRest:callHairRestInverse(armature),load,portraitMaterial:x=>x.clone()});
 return {armature,head,base,lining,stage};
}
function scene(){
 const root=new Group(),part=mesh();
 part.position.set(.03,1.65,-.07);root.add(part);
 return {scene:root,part};
}
test('hairstyle is placed in rest coordinates and follows Head without touching the live rig',async()=>{
 const source=scene(),{armature,head,base,lining,stage}=rig(async()=>source);
 const rootId=armature.uuid;
 await stage.set(style('new'));
 assert.equal(armature.uuid,rootId);
 assert.equal(base.visible,false);
 const assertPosition=(x,y,z)=>{const actual=source.part.getWorldPosition(new Vector3());assert(actual.distanceTo(new Vector3(x,y,z))<1e-8,JSON.stringify(actual.toArray()));};
 assertPosition(.03,1.65,-.07);
 head.position.y=1.60;head.rotation.y=Math.PI/2;armature.updateMatrixWorld(true);
 assertPosition(-.07,1.75,-.03);
 let released=false;
 source.part.geometry.addEventListener('dispose',()=>{released=true});
 await stage.set(null);
 assert(base.visible);assert(!lining.visible);assert(released);
 assert.equal(head.children.length,0);
});
test('a late response does not replace the newer selection or hide the base again',async()=>{
 let resolve,signal;
 const slow=scene(),fast=scene();
 const {head,stage}=rig((path,abort)=>{
   if(path==='slow'){signal=abort;return new Promise(done=>{resolve=done});}
   return Promise.resolve(fast);
 });
 const stale=stage.set(style('slow'));
 let status,scrap=false;
 slow.part.geometry.addEventListener('dispose',()=>{scrap=true});
 await stage.set(style('fast'),result=>{status=result});
 assert(signal.aborted);
 resolve(slow);await stale;
 assert(scrap);
 assert.equal(status.id,'fast');
 assert.equal(head.children[0].name,'CallHair_fast');
 stage.dispose();
 assert.equal(head.children.length,0);
});
test('separate variants have stable, distinct asset paths and labels',()=>{
 const paths=Object.values(callHairstyles).flat().map(x=>{
   assert(x.labels.uk&&x.labels.pl&&x.labels.en);
   return x.path;
 });
 assert.equal(new Set(paths).size,4);
});
