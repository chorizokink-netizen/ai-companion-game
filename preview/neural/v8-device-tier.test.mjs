import test from 'node:test';import assert from 'node:assert/strict';import {v8DeviceTier} from './v8-device-tier.mjs';
const config={pack:{width:1080,height:1920},path:'high/',low:{pack:{width:360,height:640},path:'low/'}};
const host=(width,height,dpr,ua='iPhone')=>({screen:{width,height},devicePixelRatio:dpr,navigator:{userAgent:ua}});
test('SE chooses only compact V8 and 13 keeps 1080; both orientations',()=>{
 for(const s of [host(375,667,2),host(667,375,2),host(375,812,2)])assert.equal(v8DeviceTier(config,s).path,'low/');
 for(const s of [host(390,844,3),host(844,390,3),host(390,844,3,'Desktop')])assert.equal(v8DeviceTier(config,s).path,'high/');
});
