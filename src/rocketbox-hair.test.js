import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BufferGeometry,DoubleSide,Float32BufferAttribute,FrontSide,Mesh,MeshStandardMaterial,Texture} from 'three';
import {refineRocketboxHair} from './rocketbox-hair.js';

test('Rocketbox hair keeps the authored color/alpha map, draws each winding once and feathers Mira’s fringe',()=>{
 for(const gender of ['male','female']){
   const map=new Texture();
   const geometry=new BufferGeometry();
   geometry.setAttribute('uv',new Float32BufferAttribute([0,0,1,0,1,1],2));
   const source=new MeshStandardMaterial({name:'Rocketbox_Hair',map,side:DoubleSide,transparent:true});
   const mesh=new Mesh(geometry,source);
   assert(refineRocketboxHair(mesh,gender));
   const finish=mesh.material;
   assert.equal(finish.side,FrontSide);
   assert.equal(finish.depthWrite,gender==='male');
   assert.equal(finish.transparent,true);
   assert.equal(finish.forceSinglePass,true);
   assert.equal(finish.map,map);
   assert(finish.alphaTest>0);
   assert(finish.anisotropy>0&&finish.specularIntensity<.4&&finish.clearcoat===0);
   const shader={fragmentShader:'#include <alphatest_fragment>'};
   finish.onBeforeCompile(shader);
   assert.match(shader.fragmentShader,/fwidth\(rbCoverage\)/);
   assert.match(shader.fragmentShader,gender==='male'?/smoothstep\(0\.18-rbFootprint, 0\.80, rbCoverage\)/:/smoothstep\(0\.065-rbFootprint\*\.48, 0\.94, rbCoverage\)/);
   assert.equal(shader.fragmentShader.includes('root-vMapUv.x'),gender==='female');
   assert(refineRocketboxHair(mesh,gender));
   assert.equal(mesh.material,finish);
   assert.equal(mesh.geometry,geometry);
 }
});

test('legacy hair, skin and untextured materials are not affected',()=>{
 for(const name of ['Rocketbox_Head','Rocketbox_Body','LegacyHair','Rocketbox_Hair']){
   const material=new MeshStandardMaterial({name});
   const mesh=new Mesh(new BufferGeometry(),material);
   assert.equal(refineRocketboxHair(mesh,'male'),false);
   assert.equal(mesh.material,material);
 }
});

test('Marko atlas crown finish composes with the head shader and leaves Mira unchanged',()=>{
 const geometry=new BufferGeometry();
 geometry.setAttribute('uv',new Float32BufferAttribute([0,0,1,0,1,1],2));
 const source=new MeshStandardMaterial({name:'Rocketbox_Head',map:new Texture()});
 const mesh=new Mesh(geometry,source);
 assert.equal(refineRocketboxHair(mesh,'female'),false);
 source.customProgramCacheKey=()=> 'skin-finish-test';
 source.onBeforeCompile=shader=>{shader.fragmentShader+='\n// prior skin finish'};
 assert.equal(refineRocketboxHair(mesh,'male'),true);
 assert.equal(mesh.material,source);
 const cacheKey=source.customProgramCacheKey();
 assert.match(cacheKey,/^skin-finish-test\|rocketbox-scalp-finish-v1$/);
 const shader={fragmentShader:['#include <color_fragment>','#include <roughnessmap_fragment>',
   'vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;'].join('\n')};
 source.onBeforeCompile(shader);
 assert.match(shader.fragmentShader,/rbCrown\*=1\.0-smoothstep/);
 assert.match(shader.fragmentShader,/totalSpecular \*= 1\.0-\.71\*rbCrown/);
 assert.match(shader.fragmentShader,/prior skin finish/);
 assert.equal(refineRocketboxHair(mesh,'male'),true);
 assert.equal(source.customProgramCacheKey(),cacheKey);
});
