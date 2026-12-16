import assert from 'node:assert/strict';
import test from 'node:test';
import {portraitBands,portraitBudget} from './portrait-render.js';

test('face retains full backing density while the lower band stays at DPR 1',()=>{
 assert.deepEqual(portraitBands(390,844,1.5),{y:531,upper:[585,797],lower:[390,313],lowerFrac:313/844});
 assert.deepEqual(portraitBands(390,844,1.25).upper,[488,664]);
});
test('a two-second slow run lowers the ratio by 0.25, never below 1.25',()=>{
 const b=portraitBudget();
 for(let t=0;t<2000;t+=50)assert.equal(b.frame(t),false);
 assert.equal(b.ratio,1.5);
 assert.equal(b.frame(2000),true);assert.equal(b.ratio,1.25);
 for(let t=2050;t<14000;t+=50)assert.equal(b.frame(t),false);
 assert.equal(b.ratio,1.25);
});
test('fast rendering and interruptions do not lower resolution',()=>{
 const b=portraitBudget();
 for(let t=0;t<7100;t+=17)b.frame(t);
 b.frame(33000);
 assert.equal(b.ratio,1.5);
});
