import test from 'node:test';
import assert from 'node:assert/strict';
import {checkPhoneReceipt} from './validate-heroine-phone.mjs';
function receipt(){
 const metrics={maxAttached:1,videoCount:1,canvasCount:0,cachedExpressions:0,preloads:['none'],decodedBytes:0,elementPlayed:true,elementNaturalEnds:1};
 return {profile:'iPhone SE',tier:'360',control:'audio',physicalDevice:false,mode:'after',engine:'Chromium 140',
   receipts:[{id:'speak-review',started:true,width:360,height:640,callbacks:150,quality:{corruptedVideoFrames:0}}],
   baselineBytes:100000000,peakGrowthBytes:30000001,samples:[100000000,101000000,130000001,100000000].map(bytes=>({bytes,valid:true})),
   faults:[],metrics,cleanup:{images:0,liveUrls:0,urlCreated:2,urlRevoked:2},requests:[]};
}
const settings={profile:'iPhone SE',tier:360,control:'audio'};
test('phone gate keeps strict 30 decimal MB peak even without 1080 master',()=>{
 const r=receipt();assert.equal(checkPhoneReceipt(r,settings).memoryPass,false);
 r.samples[2].bytes--;r.peakGrowthBytes--;assert.equal(checkPhoneReceipt(r,settings).memoryPass,true);
});
test('refuses incomplete or fake AAC dispatch and unreleased URLs',()=>{
 const r=receipt();r.metrics.elementNaturalEnds=0;assert.throws(()=>checkPhoneReceipt(r,settings),/AAC/);
 r.metrics.elementNaturalEnds=1;r.cleanup.urlRevoked=1;assert.throws(()=>checkPhoneReceipt(r,settings),/released/);
});
