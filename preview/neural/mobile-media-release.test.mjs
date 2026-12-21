import test from 'node:test';
import assert from 'node:assert/strict';
import {capableIPhoneScreen,videoDeviceScreen,videoMediaReleases} from './mobile-media-release.mjs';
const iphone={userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15'};
const hd={path:'media-mobile-720-1234567890abcdef/',graded:true};
const sd={path:'media-mobile-540-abcdef1234567890/',graded:true};
const pick=(w,h,dpr,nav=iphone,compact=true)=>videoMediaReleases({hd,sd,compact,nav,screen:{width:w,height:h},dpr}).map(x=>x.variant);
test('iPhone 13 and 13 mini choose 720 with 540 fallback, also landscape',()=>{
  assert.deepEqual(pick(390,844,3),['mobile-720','mobile-540']);
  assert.deepEqual(pick(375,812,3),['mobile-720','mobile-540']);
  assert.deepEqual(pick(844,390,3),['mobile-720','mobile-540']);
  assert.deepEqual(pick(402,874,3),['mobile-720','mobile-540']);
});
test('all SE configurations stay 540; unknown compact devices do too',()=>{
  assert.deepEqual(pick(320,568,2),['mobile-540']);
  assert.deepEqual(pick(375,667,2),['mobile-540']);
  assert.deepEqual(pick(375,667,3),['mobile-540']);
  assert.deepEqual(pick(700,900,2,{userAgent:'Macintosh'}),['mobile-540']);
  assert.equal(capableIPhoneScreen(iphone,null,3),false);
});
test('desktop stays 720; malformed paths never become origins',()=>{
  assert.deepEqual(pick(1300,752,1,{userAgent:'Chromium'},false),['mobile-720']);
  assert.deepEqual(videoMediaReleases({compact:false,hd:{path:'https://elsewhere/'},sd}),[]);
  assert.deepEqual(videoMediaReleases({compact:true,hd,sd:null,nav:iphone,screen:{width:375,height:667},dpr:2}),[]);
});

test('same-origin Video frame uses the phone screen, not the WebKit iframe viewport',()=>{
  const shell={location:{origin:'https://game.example'},screen:{width:390,height:844}};
  const child={location:shell.location,parent:shell,screen:{width:390,height:664}};
  assert.equal(videoDeviceScreen(child),shell.screen);
  assert.deepEqual(videoMediaReleases({compact:true,hd,sd,nav:iphone,screen:videoDeviceScreen(child),dpr:3}).map(x=>x.variant),['mobile-720','mobile-540']);
  shell.screen={width:375,height:667};
  assert.equal(capableIPhoneScreen(iphone,videoDeviceScreen(child),3),false);
});
test('cross-origin parent never controls the chosen tier',()=>{
  const location={origin:'https://game.example'},screen={width:320,height:568};
  assert.equal(videoDeviceScreen({location,screen,parent:{location:{origin:'https://elsewhere.example'},screen:{width:430,height:932}}}),screen);
  assert.equal(videoDeviceScreen({location,screen,parent:{get location(){throw Error('cross-origin');}}}),screen);
});

test('automatic no-WebGL Video can prefer a graded 540 fallback on desktop, never ungraded',()=>{
  const selected=(settings)=>videoMediaReleases({hd,sd,gradeOnly:true,...settings}).map(x=>x.variant);
  assert.deepEqual(selected({compact:false}),['mobile-720','mobile-540']);
  assert.deepEqual(selected({compact:false,hd:null}),['mobile-540']);
  assert.deepEqual(selected({compact:false,hd:null,sd:{...sd,graded:false}}),[]);
  assert.deepEqual(selected({compact:true,nav:iphone,screen:{width:320,height:568},dpr:2}),['mobile-540']);
});

test('real V8 refuses a legacy or ungraded release instead of leaking old faces',()=>{
  const high={...hd,path:'media-v8-720-1234567890abcdef/'};
  const low={...sd,path:'media-v8-540-abcdef1234567890/'};
  const pick=settings=>videoMediaReleases({compact:false,gradeOnly:true,generation:8,...settings});
  assert.deepEqual(pick({hd,sd}),[]);
  assert.deepEqual(pick({hd:{...high,graded:false},sd}),[]);
  assert.deepEqual(pick({hd:high,sd}),[{release:high,variant:'mobile-720',grade:true}]);
  assert.deepEqual(pick({hd,sd:low}),[{release:low,variant:'mobile-540',grade:true}]);
  assert.deepEqual(pick({hd:high,sd:low}).map(x=>x.release.path),[high.path,low.path]);
  assert.deepEqual(pick({hd:high,sd:low,compact:true,nav:iphone,screen:{width:375,height:667},dpr:2}).map(x=>x.release.path),[low.path]);
  assert.deepEqual(videoMediaReleases({compact:false,hd:high,sd:low}),[]);
});
