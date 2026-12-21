import assert from 'node:assert/strict';
import test from 'node:test';
import {compactPortraitViewport,iphoneFallbackDPR,portraitBands,portraitBudget} from './portrait-render.js';

test('face retains full backing density while the lower band stays at DPR 1',()=>{
 assert.deepEqual(portraitBands(390,844,1.5),{y:531,upper:[585,797],lower:[390,313],lowerFrac:313/844});
 assert.deepEqual(portraitBands(390,844,1.25).upper,[488,664]);
});
test('low frame rate reduces the backing density every two seconds down to 1',()=>{
 const b=portraitBudget();
 for(let t=0;t<2000;t+=50)assert.equal(b.frame(t),false);
 assert.equal(b.ratio,1.5);
 assert.equal(b.frame(2000),true);assert.equal(b.ratio,1.25);
 for(let t=2050;t<4000;t+=50)assert.equal(b.frame(t),false);
 assert.equal(b.frame(4000),true);assert.equal(b.ratio,1);
 for(let t=4050;t<14000;t+=50)assert.equal(b.frame(t),false);
 assert.equal(b.ratio,1);
});
test('55+ FPS must persist over two complete windows; the ratio caps at 2',()=>{
 const b=portraitBudget();
 for(let t=0;t<4000;t+=16)b.frame(t);
 assert.equal(b.ratio,1.5);
 b.frame(4000);assert.equal(b.ratio,1.75);
 for(let t=4016;t<=16000;t+=16)b.frame(t);
 assert.equal(b.ratio,2);
});
test('tab suspension resets the windows rather than lowering the ratio',()=>{
 const b=portraitBudget();
 for(let t=0;t<1900;t+=50)b.frame(t);
 assert.equal(b.frame(10000),false);
 b.reset();
 assert.equal(b.frame(14000),false);
 assert.equal(b.ratio,1.5);
});

test('iPhone Video→3D fallback limits larger render textures to the SE budget at matching DPR',()=>{
 for(const ratio of [1,1.25,1.5,1.75,2]){
  assert.equal(iphoneFallbackDPR(ratio,320,568),Math.min(1.25,ratio));
  assert.equal(iphoneFallbackDPR(ratio,568,320),Math.min(1.25,ratio));
  assert.equal(iphoneFallbackDPR(ratio,0,0),Math.min(1.25,ratio));
  const larger=iphoneFallbackDPR(ratio,390,844);
  assert.ok(larger>=1&&larger<=ratio);
  assert.ok(390*844*larger**2<=Math.max(390*844,320*568*Math.min(1.25,ratio)**2)+.001);
 }
});

test('Only compact Rocketbox can adapt below CSS density after repeated misses',()=>{
 assert(compactPortraitViewport(320,568));
 assert(compactPortraitViewport(568,320));
 assert(!compactPortraitViewport(390,844));
 assert(!compactPortraitViewport(0,0));
 const b=portraitBudget({compact:true});
 assert.equal(b.ratio,1);
 for(let t=0;t<=10000;t+=40)b.frame(t);
 assert.equal(b.ratio,.75);
 assert.equal(iphoneFallbackDPR(.875,320,568),.875);
 assert.equal(iphoneFallbackDPR(.875,320,600),.875);
 for(let t=10016;t<=14400;t+=16)b.frame(t);
 assert.equal(b.ratio,.875);
});
