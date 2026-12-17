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

test('only opted-in skin uses the packed surface atlas and cornea uses its own shader',()=>{
 const rig=createPortraitLight(new AmbientLight(),new DirectionalLight(),{
   direction:[1,0,-1],color:0xffffff,intensity:.4});
 const detail={isTexture:true},map={isTexture:true};
 const diffuse=lightPortraitMaterial(new MeshLambertMaterial(),rig);
 const material=new MeshLambertMaterial();material.map=map;
 const skin=lightPortraitMaterial(material,rig,{surface:'skin',detail});
 const cornea=lightPortraitMaterial(new MeshLambertMaterial(),rig,{surface:'cornea'});
 const compile=mat=>{
  const shader={uniforms:{},vertexShader:'',fragmentShader:'uniform float opacity;\nvec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;'};
  mat.onBeforeCompile(shader);return shader;
 };
 const skinned=compile(skin);
 assert.equal(skinned.uniforms.portraitDetail.value,detail);
 assert.match(skinned.fragmentShader,/texture2D\(portraitDetail,vMapUv\)/);
 assert.match(skinned.fragmentShader,/detail\.a/);
 assert.doesNotMatch(compile(diffuse).fragmentShader,/portraitDetail|dFdx/);
 assert.match(compile(cornea).fragmentShader,/diffuseColor\.a\*=/);
 assert.equal(new Set([skin,cornea,diffuse].map(m=>m.customProgramCacheKey())).size,3);
});
