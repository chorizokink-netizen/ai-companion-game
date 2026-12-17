import {test} from 'node:test';
import {equal} from 'node:assert/strict';
import {fastPiperWarmup} from './piper-warmup.mjs';
const origin='https://example.test';
const entry={name:origin+'/game/assets/boot.js',initiatorType:'script',duration:80,transferSize:195000,responseEnd:700};
test('speculative cold voice fetch needs a measured fast same-origin asset',()=>{
  const can=(sample)=>fastPiperWarmup([sample],origin,1000);
  equal(can(entry),true);
  equal(can({...entry,duration:400}),false); // 4 Mbit/s shared budget
  equal(can({...entry,transferSize:0}),false); // cache hit, no bandwidth sample
  equal(can({...entry,transferSize:2000}),false);
  equal(can({...entry,name:'https://other.test/assets/boot.js'}),false);
  equal(fastPiperWarmup([entry],origin,5000),false);
  equal(fastPiperWarmup([],origin,1000),false);
});
