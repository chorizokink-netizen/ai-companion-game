import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Color,Mesh,MeshStandardMaterial,PlaneGeometry,ShaderLib,Texture,Vector3} from 'three';
import {refineRocketboxFaceDetail} from './rocketbox-face-detail.js';

test('Rocketbox face shading is opt-in to a mapped head PBR material',()=>{
 for(const [name,map] of [['Rocketbox_Hair',new Texture()],['Rocketbox_Body',new Texture()],['Rocketbox_Head',null]]){
   const material=new MeshStandardMaterial({name,map});
   const original=material.onBeforeCompile;
   assert.equal(refineRocketboxFaceDetail(new Mesh(new PlaneGeometry(),material)),false);
   assert.equal(material.onBeforeCompile,original);
 }
});

test('head refinements preserve material maps, prior hooks, and live room uniforms',()=>{
 const map=new Texture(),normalMap=new Texture();
 const material=new MeshStandardMaterial({name:'Rocketbox_Head',map,normalMap});
 let called=false;
 material.onBeforeCompile=shader=>{called=true;shader.uniforms.prior={value:3}};
 material.customProgramCacheKey=()=> 'prior';
 const keyDirection=new Vector3(1,2,3).normalize(),keyColor=new Color('white'),daylight={value:0};
 assert.equal(refineRocketboxFaceDetail(new Mesh(new PlaneGeometry(),material),{gender:'male',keyDirection,keyColor,daylight}),true);
 assert.equal(material.map,map);
 assert.equal(material.normalMap,normalMap);
 assert.equal(material.customProgramCacheKey(),'prior|rocketbox-face-detail-v2');
 const shader={uniforms:{},fragmentShader:ShaderLib.standard.fragmentShader};
 material.onBeforeCompile(shader);
 assert.ok(called);
 assert.equal(shader.uniforms.prior.value,3);
 assert.equal(shader.uniforms.rbFaceKeyDirection.value,keyDirection);
 assert.equal(shader.uniforms.rbFaceKeyColor.value,keyColor);
 assert.equal(shader.uniforms.rbFaceDaylight,daylight);
 assert.equal(shader.uniforms.rbFaceMale.value,1);
 assert.ok(shader.fragmentShader.includes('roughnessFactor,.83,rbSkin*.88'));
 assert.ok(shader.fragmentShader.includes('float rbSkin='));
 assert.ok(shader.fragmentShader.includes('float rbSclera='));
 assert.ok(shader.fragmentShader.includes('float rbNeck='));
 assert.ok(shader.fragmentShader.includes('vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;'));
});
