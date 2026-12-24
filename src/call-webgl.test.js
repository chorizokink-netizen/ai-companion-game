import {ACTIVE_HEROINE} from '../shared/heroine-config.mjs';
const activeId=ACTIVE_HEROINE.id;
import test from 'node:test';
import assert from 'node:assert/strict';
import {hasCallWebGL} from './call-webgl.js';
import {noWebGLVideoPortrait} from './call-video-mode.js';
import {MARKO_ENABLED} from '../shared/companions.mjs';

test('3D capability probes WebGL 2 once per document and releases the context',()=>{
 const calls=[];
 const document={createElement(type){
   assert.equal(type,'canvas');
   return {getContext(name){calls.push(name);return {getExtension(id){
     calls.push(id);return {loseContext(){calls.push('released')}};
   }}}};
 }};
 assert.equal(hasCallWebGL(document),true);
 assert.equal(hasCallWebGL(document),true);
 assert.deepEqual(calls,['webgl2','WEBGL_lose_context','released']);
 assert.equal(hasCallWebGL({createElement(){return {getContext(){return null}}}}),false);
 assert.equal(hasCallWebGL({createElement(){throw Error('disabled')}}),false);
});
test('no-WebGL Video chooses the cast and remains ephemeral, opt-out and fail-closed',()=>{
 const prefs={enabled:false,faces:{female:'mira-3',male:''}};
 assert.equal(noWebGLVideoPortrait(prefs,null,'female'),activeId);
 assert.equal(noWebGLVideoPortrait(prefs,null,'male'),MARKO_ENABLED?'marko-1':activeId);
 assert.equal(noWebGLVideoPortrait(prefs,false,'male'),'');
 assert.equal(noWebGLVideoPortrait(prefs,null,'male',true),'');
 assert.equal(noWebGLVideoPortrait(prefs,null,'invalid'),'');
 assert.deepEqual(prefs,{enabled:false,faces:{female:'mira-3',male:''}});
});
