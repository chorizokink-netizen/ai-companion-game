import test from 'node:test';
import assert from 'node:assert/strict';
import {candidateVoiceDescriptor,validateVoiceHandoff} from './validate-heroine-voice-handoff.mjs';
import {ACTIVE_HEROINE} from '../shared/heroine-config.mjs';
import {heroineDialogueProfile} from '../shared/heroine-dialogue-profile.mjs';
import handoff from '../shared/heroine-candidates/heroine-006-voice.json' with {type:'json'};
const provisional={id:'heroine-006',mode:'validated-master',assetRoot:'assets-src/heroine-candidates/heroine-006',manifest:'master/manifest.json',mouthRegion:[82,140,35,16],runtime:{width:1080,height:1920,assetLayout:'validated-master',selfies:true}};
test('selected #6 voice handoff verifies all signed AAC sources and canonical 180 entries without activation',async()=>{
 const receipt=await validateVoiceHandoff();
 assert.equal(receipt.result,'VOICE_HANDOFF_PASS');assert.equal(receipt.activationAllowed,false);
 assert.equal(receipt.recordings,53);assert.equal(receipt.authoredTexts,127);assert.equal(receipt.newScenarioTexts,63);
 assert.equal(receipt.recordingBytes,1117872);
});
test('candidate descriptor consumes the same profile including all seven scenario banks, not old video',()=>{
 const d=candidateVoiceDescriptor(provisional);
 assert.equal(d.id,'heroine-006');assert.notEqual(d.assetRoot,ACTIVE_HEROINE.assetRoot);
 const p=heroineDialogueProfile(d);assert.strictEqual(p,heroineDialogueProfile());assert.equal(p.entries.length,180);
 assert.equal(Object.keys(p.scenario).length,7);
 assert.equal(Object.values(p.scenario).flat().length,63);
 assert.deepEqual(d.voice,handoff.voice);assert.equal(d.speech.recordedGoal,113);
 assert(!Object.hasOwn(d,'activationAllowed'));
});
test('candidate rejects wrong id, source, visual mode, voice and incompatible dialogue',()=>{
 for(const patch of [{id:'mira-2'},{assetRoot:'assets-src/neural-video'},{mode:'legacy'},{manifest:'wrong.json'},{voice:{...handoff.voice,speakerId:2}},{speech:{dialogue:'wrong'}},{speech:{recordedGoal:53}}])assert.throws(()=>candidateVoiceDescriptor({...provisional,...patch}));
 assert.throws(()=>candidateVoiceDescriptor(provisional,{...handoff,activationAllowed:true}));
});
test('handoff rejects substituted sidecar, wrong phrase totals and unverified audio claims',async()=>{
 for(const mutate of [h=>h.recordings[0].audio.sha256='f'.repeat(64),h=>h.catalog.recorded=113,h=>h.recordings[0].id=h.recordings[1].id]){const h=structuredClone(handoff);mutate(h);await assert.rejects(validateVoiceHandoff(h));}
});
