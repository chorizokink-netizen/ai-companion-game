import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AmbientLight,DirectionalLight,MeshLambertMaterial} from 'three';
import {createPortraitLight,lightPortraitMaterial} from './portrait-light.js';

test('room changes update already compiled portrait shader uniforms in place',()=>{
 const ambient=new AmbientLight(0xff0000,1.2);
 const key=new DirectionalLight(0xffffff,1.8);
 const rig=createPortraitLight(ambient,key,{direction:[1,0,-1],color:0xffee00,intensity:.4});
 const material=lightPortraitMaterial(new MeshLambertMaterial(),rig);
 const shader={uniforms:{},vertexShader:'',fragmentShader:''};
 material.onBeforeCompile(shader);
 const {portraitKeyDirection,portraitFill,portraitRim}=shader.uniforms;
 const before={fill:portraitFill.value.clone(),rim:portraitRim.value.clone(),direction:portraitKeyDirection.value.clone()};
 key.position.set(-1,1,1);
 ambient.color.set(0x0000ff);
 rig.update({direction:[-1,0,-1],color:0x00eeff,intensity:.5});
 assert.equal(portraitFill.value,rig.fill);
 assert.notDeepEqual(portraitFill.value,before.fill);
 assert.notDeepEqual(portraitRim.value,before.rim);
 assert.notDeepEqual(portraitKeyDirection.value,before.direction);
});
