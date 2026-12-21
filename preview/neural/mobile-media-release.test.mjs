import test from 'node:test';
import assert from 'node:assert/strict';
import {capableIPhoneScreen,videoMediaReleases} from './mobile-media-release.mjs';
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
