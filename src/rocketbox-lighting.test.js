import test from 'node:test';
import assert from 'node:assert/strict';
import {AmbientLight,DirectionalLight,MeshLambertMaterial,MeshStandardMaterial,ShaderLib,Texture} from 'three';
import {createPortraitLight} from './portrait-light.js';
import {createRocketboxLightVectors,rocketboxRoomLight,shadeRocketboxPortrait} from './rocketbox-lighting.js';

const rim={direction:[-.7,.32,-.6],color:0xb6d6ff,intensity:.45};
test('Rocketbox soft room key retains direction and authored colours',()=>{
 const profile={lighting:{lightDirectColor:0xeefecc,lightDirectTheta:.28,lightAmbientIntensity:1.55,
   lightDirectIntensity:2.1},exposure:1.4,rim,daylight:1};
 const value=rocketboxRoomLight(profile);
 assert.equal(value.lighting.lightDirectColor,profile.lighting.lightDirectColor);
 assert.equal(value.lighting.lightDirectTheta,profile.lighting.lightDirectTheta);
 assert.equal(value.rim,rim);
 assert(value.lighting.lightAmbientIntensity<profile.lighting.lightAmbientIntensity);
 assert(value.lighting.lightDirectIntensity<profile.lighting.lightDirectIntensity);
 assert(value.exposure<profile.exposure);
 assert.equal(profile.lighting.lightAmbientIntensity,1.55);
});

test('Portrait fill responds to current room key and reuses uniform vectors',()=>{
 const ambient=new AmbientLight(0xffe6ce,1.3),key=new DirectionalLight(0xfff4e3,1.8);
 key.position.set(.4,.6,.7);
 const portrait=createPortraitLight(ambient,key,rim),lights=createRocketboxLightVectors(portrait);
 lights.updatePortraitFill();
 const fill=lights.fillDirection;
 assert(fill.x<0&&Math.abs(fill.length()-1)<.00001);
 key.position.x=-.5;portrait.update(rim);lights.updatePortraitFill();
 assert.equal(fill,lights.fillDirection);
 assert(fill.x>0&&Math.abs(fill.length()-1)<.00001);
});

test('Only authored Rocketbox materials receive lighting; head contact cannot leak to hair or eyes',()=>{
 const lights=createRocketboxLightVectors(createPortraitLight(new AmbientLight(),new DirectionalLight(),rim));
 const map=new Texture();
 const compile=(name)=>{
  const material=new MeshStandardMaterial({name,map});
  material.onBeforeCompile=shader=>{shader.uniforms.previous={value:7}};
  assert(shadeRocketboxPortrait(material,lights));
  assert(shadeRocketboxPortrait(material,lights));
  const shader={vertexShader:ShaderLib.standard.vertexShader,fragmentShader:ShaderLib.standard.fragmentShader,uniforms:{}};
  material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.previous.value,7);
  assert.equal(shader.uniforms.rbPortraitFillDirection.value,lights.fillDirection);
  assert.equal(shader.fragmentShader.match(/float rbPortraitSoft=/g)?.length,1);
  assert(shader.vertexShader.includes('rbPortraitWorldN'));
  assert(!shader.fragmentShader.includes('*rbPortraitKeyDirection'));
  return shader.fragmentShader;
 };
 const head=compile('Rocketbox_Head'),hair=compile('Rocketbox_Hair');
 assert(head.includes('rbPortraitContact'));
 assert(!hair.includes('rbPortraitContact'));
 assert(!shadeRocketboxPortrait(new MeshLambertMaterial({name:'Rocketbox_Head',map}),lights));
 assert(!shadeRocketboxPortrait(new MeshStandardMaterial({name:'Other',map}),lights));
});

test('Evening uses an amber key and a brighter rim without flattening the shadows',()=>{
 const profile={lighting:{lightDirectColor:0xfff2e4,lightAmbientColor:0xfff3e9,
   lightDirectTheta:-.28,lightAmbientIntensity:1.55,lightDirectIntensity:2.1},
   exposure:1.25,rim,daylight:0};
 const value=rocketboxRoomLight(profile);
 const getBlue=hex=>hex&0xff;
 assert.equal(value.lighting.lightDirectTheta,profile.lighting.lightDirectTheta);
 assert(getBlue(value.lighting.lightDirectColor)<getBlue(profile.lighting.lightDirectColor));
 assert(getBlue(value.lighting.lightAmbientColor)>getBlue(value.lighting.lightDirectColor));
 assert(value.lighting.lightAmbientIntensity/value.lighting.lightDirectIntensity<1.55/2.1);
 assert(value.rim.intensity>rim.intensity);
 assert.equal(profile.rim,rim);
 assert.equal(profile.exposure,1.25);
});
