import test from 'node:test';
import assert from 'node:assert/strict';
import {Float32BufferAttribute} from 'three';
import {createFaceRhythm,rocketboxRoundedMouth,refineRocketboxRoundVowels} from './call-face-life.js';

test('varied natural blink intervals and roughly 70% lens attention',()=>{
 let seed=23;
 const rhythm=createFaceRhythm(()=>((seed=(1664525*seed+1013904223)>>>0)/2**32));
 let prev=0,lens=0,off=0,blinking=false,seen=[];
 for(let ms=0;ms<180_000;ms+=10){
   const f=rhythm.sample(ms);
   if(f.contact)lens++;else off++;
   if(f.blink>.7&&!blinking){seen.push(ms-prev);prev=ms;}
   blinking=f.blink>.7;
   assert(Math.abs(f.yaw)<=.24&&f.pitch<=.15);
 }
 assert(seen.length>25);
 assert(seen.every(x=>x>=2000&&x<=6010));
 assert(new Set(seen).size>15);
 assert(lens/(lens+off)>.67&&lens/(lens+off)<.74);
});

test('questions and the two greeting smiles are transients, not a held face',()=>{
 const r=createFaceRhythm(()=>.5);
 r.question(200);
 r.warm('greeting',200);
 assert.equal(r.sample(50).smile,0);
 assert(r.sample(460).brow>.9);
 assert.equal(r.sample(600).warm,'greeting');
 assert.equal(r.sample(2400).warm,null);
 assert.equal(r.sample(2400).brow,0);
 r.warm('farewell',3000);
 assert.equal(r.sample(3300).warm,'farewell');
 assert.equal(r.sample(4750).smile,0);
});

test('rounded O opens the jaw and U relies on protrusion, with no residual opening at silence',()=>{
 const o=rocketboxRoundedMouth('sil','O',1),u=rocketboxRoundedMouth('O','U',1);
 assert.ok(o.jawOpen===0&&o.mouthFunnel>2*u.mouthFunnel&&u.jawOpen>.2);
 assert.ok(u.mouthPucker>4*o.mouthPucker);
 assert.deepEqual(rocketboxRoundedMouth('U','sil',1),{jawOpen:0,mouthFunnel:0,mouthPucker:0});
});

test('round vowel correction modifies only the lip region, once per imported face',()=>{
 const attr=values=>new Float32BufferAttribute(values,3);
 const original=attr([0,0,0,0,0,0]);
 const mesh={material:{name:'Rocketbox_Head'},
   morphTargetDictionary:{viseme_O:0,viseme_U:1,jawOpen:2,mouthFunnel:3},
   geometry:{attributes:{position:attr([.018,1.551,.053,.01,1.50,.053])},
     morphTargetsRelative:true,userData:{},morphAttributes:{position:[original,original,
       attr([0,-.015,0,0,-.015,0]),attr([0,0,.005,0,0,.005])]}}};
 refineRocketboxRoundVowels(mesh,'female');
 const [o,u]=mesh.geometry.morphAttributes.position;
 assert(o.getX(0)<0&&o.getY(0)<0);
 assert(u.getX(0)<o.getX(0)&&u.getZ(0)>o.getZ(0));
 assert.deepEqual(Array.from(o.array.slice(3)),[0,0,0]);
 assert.deepEqual(Array.from(u.array.slice(3)),[0,0,0]);
 assert.equal(original.getY(0),0);
 refineRocketboxRoundVowels(mesh,'female');
 assert.equal(mesh.geometry.morphAttributes.position[0],o);
});
