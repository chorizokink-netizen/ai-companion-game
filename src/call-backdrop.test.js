import test from 'node:test';
import assert from 'node:assert/strict';
import {callBackdrop} from './call-backdrop.js';

test('calls select their own room and one local-time lighting preset',()=>{
 for(const [gender,cast] of [['female','mira'],['male','marko']]){
  for(const [h,variant] of [[6,'evening'],[7,'day'],[17,'day'],[18,'evening'],[23,'evening']]){
   const x=callBackdrop(gender,h);
   assert.equal(x.variant,variant);
   assert.equal(x.regular,`backgrounds/${cast}-${variant}.webp`);
   assert.equal(x.large,`backgrounds/${cast}-${variant}@3x.webp`);
   assert.equal(Math.sign(x.rim.direction[0]),cast==='marko'&&variant==='day'?1:-1);
   assert(x.rim.direction[2]<0);
   assert(x.lighting.lightDirectIntensity>0);
  }
 }
});
