import {ACTIVE_HEROINE} from '../shared/heroine-config.mjs';
const activeId=ACTIVE_HEROINE.id;
import test from 'node:test';
import assert from 'node:assert/strict';
import {MARKO_ENABLED} from '../shared/companions.mjs';
import {callVideoMessage,callVideoPortrait,callVideoStorage,callVideoUrl,readCallVideoOverride,readCallVideoPrefs,releaseEmbeddedVideo,saveCallVideoPrefs,syncVideoPause,videoFaces,wantsCallVideo,webCallVideoAvailable} from './call-video-mode.js';

test('Mira 2 is the only face, fresh default, and every stored face migrates without removing its source',()=>{
  const fresh=readCallVideoPrefs();
  assert.deepEqual(videoFaces,{female:[activeId]});
  assert.equal(wantsCallVideo(fresh,null),true);
  assert.equal(callVideoPortrait(fresh,true,'female'),activeId);
  for(const old of ['mira-1','mira-2',activeId,'mira-3','marko-1','']){
    const valid={enabled:false,faces:{female:old,male:'marko-1'}};
    assert.equal(callVideoPortrait(valid,null,'female'),activeId);
    assert.equal(callVideoPortrait(valid,null,'male'),activeId);
    assert.equal(callVideoPortrait(valid,true,'female',true),'');
    assert.equal(callVideoPortrait(valid,false,'female'),'');
    assert.equal(callVideoPortrait(valid,null,'constructor'),'');
  }
});
test('query overrides never mutate saved mode; malformed stored values migrate',()=>{
  const mem=new Map();
  const storage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  const saved=saveCallVideoPrefs(storage,{enabled:false,faces:{female:'mira-3',male:'marko-3'}});
  assert.deepEqual(readCallVideoPrefs(storage),saved);
  assert.equal(saved.faces.male,'marko-3');
  assert.equal(saved.faces.female,activeId);
  assert.equal(readCallVideoOverride('?video=1'),true);
  assert.equal(readCallVideoOverride('?video=0'),false);
  assert.equal(readCallVideoOverride('?video=false'),null);
  assert.equal(wantsCallVideo(saved,readCallVideoOverride('?video=0')),false);
  assert.equal(readCallVideoPrefs(storage).enabled,true);
  assert.deepEqual(saveCallVideoPrefs(storage,{enabled:'1',faces:{female:'marko-1',male:'marko-9'}}),{enabled:true,faces:{female:activeId,male:''}});
  assert.equal(callVideoStorage({get localStorage(){throw Error('disabled');}}),null);
});
test('saved alternate portraits and Marko URLs migrate to Mira 2',()=>{
 const raw=JSON.stringify({enabled:true,faces:{female:'mira-1',male:'marko-2'}}), storage={getItem:()=>raw};
 const prefs=readCallVideoPrefs(storage,'male');
 assert.equal(prefs.faces.female,activeId);
 assert.equal(prefs.faces.male,'marko-2');
 assert.equal(readCallVideoPrefs(storage).faces.female,activeId);
 assert.equal(callVideoPortrait(prefs,false,'female'),'');
 for(const id of ['mira-1','mira-3','marko-2'])assert.equal(callVideoUrl(id,'./','https://demo.test/ai-companion-game/','https://demo.test').search,'?game=1&face='+activeId);
});
test('video URL stays on the root Pages origin and carries only the chosen face',()=>{
  const url=callVideoUrl(activeId,'./','https://demo.test/ai-companion-game/?foo=1#secret','https://demo.test');
  assert.equal(url.href,'https://demo.test/ai-companion-game/video-mode/?game=1&face='+activeId);
  assert.equal(callVideoUrl(activeId,'./','https://demo.test/ai-companion-game/','https://demo.test',{fallback3D:true}).search,'?game=1&face='+activeId+'&fallback=3d');
  assert.equal(callVideoUrl(activeId,'https://else.test/','https://demo.test/ai-companion-game/','https://demo.test'),null);
  assert.equal(callVideoUrl(activeId,'./','https://else.test/','https://demo.test'),null);
  assert.equal(callVideoUrl(activeId,'./','file:///game/index.html'),null);
  assert.equal(callVideoUrl(activeId+'&secret=1','./','https://demo.test/'),null);
});
test('same origin and the exact iframe WindowProxy are both required',()=>{
  const frame={};const origin='https://demo.test';
  const event={source:frame,origin,data:{type:'tykho:video-ready'}};
  assert.equal(callVideoMessage(event,frame,origin),'ready');
  assert.equal(callVideoMessage({...event,data:{type:'tykho:video-first-frame'}},frame,origin),'first-frame');
  assert.equal(callVideoMessage({...event,data:{type:'tykho:video-settings'}},frame,origin),'settings');
  assert.equal(callVideoMessage({...event,data:{type:'tykho:video-fallback'}},frame,origin),'fallback');
  assert.equal(callVideoMessage({...event,source:{}},frame,origin),null);
  assert.equal(callVideoMessage({...event,origin:'https://else.test'},frame,origin),null);
  assert.equal(callVideoMessage({...event,data:{type:'constructor'}},frame,origin),null);
  assert.equal(callVideoMessage({...event,origin:'null'},frame,'null'),null);
});
test('mode is available only in the web build',()=>{
  assert.equal(webCallVideoAvailable({location:{protocol:'https:'}}),true);
  assert.equal(webCallVideoAvailable({location:{protocol:'http:'}}),true);
  assert.equal(webCallVideoAvailable({location:{protocol:'file:'}}),false);
  assert.equal(webCallVideoAvailable({location:{protocol:'https:'},Capacitor:{isNativePlatform:()=>true}}),false);
});

test('pause and resume each cross the same-origin bridge exactly once',()=>{
  const origin='https://demo.test',messages=[];
  const child={postMessage:(event,target)=>messages.push([event,target])};
  let paused=false;
  for(const next of [false,true,true,false,false])paused=syncVideoPause(child,origin,next,paused);
  assert.equal(paused,false);
  assert.deepEqual(messages,[[{type:'tykho:video-pause'},origin],[{type:'tykho:video-resume'},origin]]);
  assert.equal(syncVideoPause(child,'null',true,false),false);
  assert.equal(messages.length,2);
});

test('release stops the live child and decoder synchronously before 3D can mount',()=>{
 const origin='https://demo.test',calls=[];
 const source={remove:()=>calls.push('remove-source')};
 const media={
   readyState:4,srcObject:{getTracks:()=>[{stop:()=>calls.push('track-stop')}]},
   hasAttribute:()=>true,pause:()=>calls.push('pause'),
   removeAttribute:()=>calls.push('remove-src'),querySelectorAll:()=>[source],
   load:()=>calls.push('load'),
 };
 const child={
   location:{origin},Event,dispatchEvent:event=>calls.push(event.type),
   document:{querySelectorAll:()=>[media]},
 };
 assert.equal(releaseEmbeddedVideo({contentWindow:child},origin),true);
 assert.equal(media.srcObject,null);
 assert.deepEqual(calls,['tykho:video-release','pause','track-stop','remove-src','remove-source','load']);
 assert.equal(releaseEmbeddedVideo({contentWindow:child},'https://else.test'),false);
 assert.equal(releaseEmbeddedVideo(null,origin),false);
 assert.equal(calls.length,6);
});
