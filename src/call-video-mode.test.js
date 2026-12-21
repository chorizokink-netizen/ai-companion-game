import test from 'node:test';
import assert from 'node:assert/strict';
import {realCallLaunch,realCallPortrait,realCallPosterUrl,callVideoMessage,callVideoPortrait,callVideoStorage,callVideoUrl,readCallVideoOverride,readCallVideoPrefs,releaseEmbeddedVideo,saveCallVideoPrefs,syncVideoPause,videoFaces,wantsCallVideo,webCallVideoAvailable} from './call-video-mode.js';

test('3D is the fresh default and video needs an explicitly selected matching face',()=>{
  const fresh=readCallVideoPrefs();
  assert.equal(wantsCallVideo(fresh,null),false);
  assert.equal(callVideoPortrait(fresh,true,'female'),'');
  const valid={enabled:true,faces:{female:'mira-3',male:'marko-1'}};
  assert.equal(callVideoPortrait(valid,null,'female'),'mira-3');
  assert.equal(callVideoPortrait(valid,null,'male'),'marko-1');
  assert.equal(callVideoPortrait(valid,true,'female',true),'');
  assert.equal(callVideoPortrait(valid,false,'female'),'');
  assert.equal(callVideoPortrait({enabled:true,faces:{female:'marko-1'}},null,'female'),'');
  assert.equal(callVideoPortrait(valid,null,'constructor'),'');
});
test('query overrides never mutate saved mode; malformed stored values are ignored',()=>{
  const mem=new Map();
  const storage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  const saved=saveCallVideoPrefs(storage,{enabled:true,faces:{female:videoFaces.female[1],male:videoFaces.male[2]}});
  assert.deepEqual(readCallVideoPrefs(storage),saved);
  assert.equal(readCallVideoOverride('?video=1'),true);
  assert.equal(readCallVideoOverride('?video=0'),false);
  assert.equal(readCallVideoOverride('?video=false'),null);
  assert.equal(wantsCallVideo(saved,readCallVideoOverride('?video=0')),false);
  assert.equal(readCallVideoPrefs(storage).enabled,true);
  assert.deepEqual(saveCallVideoPrefs(storage,{enabled:'1',faces:{female:'marko-1',male:'marko-9'}}),{enabled:false,faces:{female:'',male:''}});
  assert.equal(callVideoStorage({get localStorage(){throw Error('disabled');}}),null);
});
test('video URL stays on the root Pages origin and carries only the chosen face',()=>{
  const url=callVideoUrl('mira-2','./','https://demo.test/ai-companion-game/?foo=1#secret','https://demo.test');
  assert.equal(url.href,'https://demo.test/ai-companion-game/video-mode/?game=1&face=mira-2');
  assert.equal(callVideoUrl('mira-2','./','https://demo.test/ai-companion-game/','https://demo.test',{fallback3D:true}).search,'?game=1&face=mira-2&fallback=3d');
  assert.equal(callVideoUrl('mira-2','https://else.test/','https://demo.test/ai-companion-game/','https://demo.test'),null);
  assert.equal(callVideoUrl('mira-2','./','https://else.test/','https://demo.test'),null);
  assert.equal(callVideoUrl('mira-2','./','file:///game/index.html'),null);
  assert.equal(callVideoUrl('mira-2&secret=1','./','https://demo.test/'),null);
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

test('public calls ignore legacy opt-out nudges, choose all six faces, and never select a 3D mode',()=>{
 for(const gender of ['female','male']){
   assert.equal(realCallPortrait({enabled:false},gender),videoFaces[gender][0]);
   for(const face of videoFaces[gender]){
     const prefs={enabled:false,faces:{[gender]:face}};
     assert.equal(realCallPortrait(prefs,gender),face);
     assert.equal(realCallPortrait(prefs,gender,true),'');
   }
 }
 assert.equal(realCallPortrait(null,'constructor'),'');
 assert.equal(realCallLaunch(''),true);
 assert.equal(realCallLaunch('?lang=pl'),true);
 assert.equal(realCallLaunch('?video=1'),true);
 assert.equal(realCallLaunch('?video=1&call-review=1'),false);
 assert.equal(realCallLaunch('?video=0'),false);
 assert.equal(realCallLaunch('?call-review=1'),false);
 assert.equal(callVideoUrl('marko-3','./','https://game.test/ai-companion-game/','https://game.test',{real:true,lang:'pl'}).search,'?game=1&face=marko-3&real=1&lang=pl');
});

test('real V8 uses new poster and iframe paths, beyond the legacy cache keys',()=>{
 const origin='https://game.test', root=origin+'/ai-companion-game/';
 const from=root+'?lang=uk';
 const path=callVideoUrl('mira-1','./',from,origin,{real:true}).pathname;
 assert.equal(path,'/ai-companion-game/video-mode/v8.html');
 assert.equal(callVideoUrl('mira-1','./',from,origin).pathname,'/ai-companion-game/video-mode/');
 for(const id of Object.values(videoFaces).flat())
   assert.equal(realCallPosterUrl(id,'./',from),root+'video-mode/portraits-v8/'+id+'.webp');
 assert.equal(realCallPosterUrl('mira-1/../../legacy','./',from),'');
});
