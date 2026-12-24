import signedUk from './heroine-signed-uk.json' with {type:'json'};
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ACTIVE_HEROINE,assertHeroineConfig,heroineManifestPath,heroinePackSource,heroineVoiceFiles,heroineCaptionFor,knownPortraitIds} from './heroine-config.mjs';
import {SINGLE_MIRA_PORTRAIT,isDisabledCompanionAsset,getEnabledPortraitIds,COMPANION_ASSET_DISABLED_PATTERN} from './companions.mjs';
import {callVideoUrl,videoFaces,readCallVideoPrefs} from '../src/call-video-mode.js';
import {neuralPortraitFor} from '../src/ai/neural-pack-v1.js';
import {heroineRuntimeInventory} from '../scripts/stage-heroine-release.mjs';

test('current descriptor and exact signed dialogue/voice remain the published profile',async()=>{
 assertHeroineConfig(ACTIVE_HEROINE);
 assert.equal(SINGLE_MIRA_PORTRAIT,ACTIVE_HEROINE.id);
 const source=JSON.parse(await readFile(heroineManifestPath(),'utf8'));
 assert.equal(source.portraitId,ACTIVE_HEROINE.id);assert.equal(source.width,ACTIVE_HEROINE.runtime.width);assert.equal(source.height,ACTIVE_HEROINE.runtime.height);
 assert.equal(source.voiceProfile.speaker.toLowerCase(),ACTIVE_HEROINE.voice.speaker);assert.equal(source.voiceProfile.sid,ACTIVE_HEROINE.voice.speakerId);
 assert.equal(source.phrases.length,53);assert.deepEqual(source.phrases.map(({id,text,tags,tier})=>({id,text,tags,...(tier?{tier}:{})})),signedUk);assert(source.phrases.every(p=>heroineCaptionFor(p)===p.text));
 if(ACTIVE_HEROINE.mode==='legacy')assert.equal(heroinePackSource(4)+'/manifest.json',heroineManifestPath());
 for(const file of heroineVoiceFiles)assert((await readFile('public/voice/'+file)).length>0);
 const runtime=heroineRuntimeInventory(source,4);assert.deepEqual(runtime.phrases,source.phrases);assert.deepEqual(runtime.assets,Object.fromEntries(['listen','think','smile','empathy','greet','farewell'].map(key=>[key,source.assets[key]])));
 assert.equal(heroineRuntimeInventory(source,1).phrases.length,23);
});
test('active portrait is the sole route, unknown candidates never serve or enable',()=>{
 assert.deepEqual(getEnabledPortraitIds(knownPortraitIds),[ACTIVE_HEROINE.id]);assert.deepEqual(videoFaces.female,[ACTIVE_HEROINE.id]);
 for(const id of ['heroine-new','mira-88','mira-1','mira-3','marko-1'].filter(id=>id!==ACTIVE_HEROINE.id)){
  const path='video-mode/portraits/'+id+'.webp';assert(isDisabledCompanionAsset(path));assert(COMPANION_ASSET_DISABLED_PATTERN.test(path));
  assert.equal(neuralPortraitFor('female','?portrait='+id),ACTIVE_HEROINE.id);
 }
 assert.equal(callVideoUrl('heroine-new','/','https://example.test/','https://example.test'),null);
 assert.equal(callVideoUrl('mira-1','/','https://example.test/','https://example.test').searchParams.get('face'),ACTIVE_HEROINE.id);
 assert.equal(readCallVideoPrefs({getItem:()=>JSON.stringify({enabled:false,faces:{female:'mira-1'}})}).faces.female,ACTIVE_HEROINE.id);
});
test('replacement descriptor validates shape but cannot activate by a query or environment',()=>{
 const prepared={...ACTIVE_HEROINE,id:'heroine-next',mode:'validated-master',assetRoot:'assets-src/heroine-candidates/heroine-next',manifest:'master/manifest.json',runtime:{width:1080,height:1920,assetLayout:'validated-master',selfies:true}};
 assert.equal(assertHeroineConfig(prepared),prepared);
 for(const bad of [{...prepared,id:'../../face'},{...prepared,manifest:'../manifest.json'}, {...prepared,voice:{...prepared.voice,speakerId:2}}, {...prepared,runtime:{...prepared.runtime,width:720}}, {...prepared,id:'mira-2'}, {...prepared,runtime:{...prepared.runtime,selfies:false}}])assert.throws(()=>assertHeroineConfig(bad));
 assert(isDisabledCompanionAsset('portraits/heroine-unselected.webp'));
});
