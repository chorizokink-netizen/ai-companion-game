// This is an offline maintainer handoff. Never imported by the game or used
// as activation evidence. It does not modify the candidate visual descriptor.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,lstat} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ACTIVE_HEROINE,assertHeroineConfig} from '../shared/heroine-config.mjs';
import {heroineDialogueProfile} from '../shared/heroine-dialogue-profile.mjs';
import handoff from '../shared/heroine-candidates/heroine-006-voice.json' with {type:'json'};
const root=resolve(import.meta.dirname,'..');
const sha=data=>createHash('sha256').update(data).digest('hex');
const readJson=async(path)=>JSON.parse(await readFile(resolve(root,path),'utf8'));
const same=(a,b)=>assert.deepEqual(a,b);
async function verify(file){
 assert.match(file.path,/^(shared\/heroine-|public\/voice\/|assets-src\/neural-video\/verified-v3-speech\/)[a-zA-Z0-9_./-]+$/);
 assert(!file.path.split('/').includes('..'));
 const path=resolve(root,file.path); assert((await lstat(path)).isFile());
 const data=await readFile(path); assert.equal(data.length,file.bytes,file.path); assert.equal(sha(data),file.sha256,file.path); return data;
}
// Compose only with an explicitly provided full visual descriptor. The caller
// must still run #147 intake independently; this returns no activation flag.
export function candidateVoiceDescriptor(visual,h=handoff){
 assert.equal(h.activationAllowed,false);assert.equal(h.candidateId,'heroine-006');
 assert.equal(visual.id,h.candidateId);assert.ok(['validated-master','validated-phone'].includes(visual.mode));
 assert.equal(visual.assetRoot,'assets-src/heroine-candidates/heroine-006');
 assert.equal(visual.manifest,visual.mode==='validated-phone'?'phone/manifest.json':'master/manifest.json');
 if(visual.voice) same(visual.voice,h.voice);
 if(visual.speech) for(const [key,value] of Object.entries(visual.speech)) assert.equal(value,h.speech[key]);
 return assertHeroineConfig({...visual,speech:{...h.speech},voice:{...h.voice}});
}
export async function validateVoiceHandoff(h=handoff){
 assert.equal(h.schema,1);assert.equal(h.activationAllowed,false);
 assert.equal(h.candidateId,'heroine-006');assert.equal(h.fallbackPortraitId,'mira-2');
 assert.equal(h.readiness,'voice-and-dialogue-prepared-only');
 same(h.voice,ACTIVE_HEROINE.voice);for(const [key,value] of Object.entries(h.speech)) assert.equal(value,ACTIVE_HEROINE.speech[key]);
 const signed=JSON.parse(await verify(h.catalog.signed));const text=JSON.parse(await verify(h.catalog.authored));
 assert.equal(signed.length,53);assert.equal(text.length,127);assert.equal(text.filter(x=>x.group==='scenario').length,63);
 same([h.catalog.recorded,h.catalog.text,h.catalog.newScenarioTexts,h.catalog.unrecordedNewGoal],[53,127,63,60]);
 assert.equal(53+60,h.speech.recordedGoal);
 const modelFiles=[h.voice.model+'-q8.onnx',h.voice.model+'.onnx.json',h.voice.runtime+'.wasm',h.voice.runtime+'.mjs','MODEL_CARD','Piper-voices-README.md'];
 same(h.voiceAssets.map(x=>x.path),modelFiles.map(x=>'public/voice/'+x));
 for(const row of h.voiceAssets)await verify(row);
 const model=await readJson('public/voice/'+h.voice.model+'.onnx.json');
 assert.equal(model.speaker_id_map[h.voice.speaker],h.voice.speakerId);
 const manifest=JSON.parse(await verify(h.recordingManifest));const audit=JSON.parse(await verify(h.recordingAudit));
 assert.equal(manifest.portraitId,h.fallbackPortraitId);same(manifest.voiceProfile,h.recordingVoiceProfile);
 assert.equal(manifest.phrases.length,53);assert.equal(h.recordings.length,53);
 const ids=new Set();let bytes=0;
 for(const [i,row] of h.recordings.entries()){
  const p=manifest.phrases[i], s=signed[i];assert(!ids.has(row.id));ids.add(row.id);
  for(const key of ['id','text','tags','tier'])same(p[key],s[key]);
  assert.equal(row.id,p.id);assert.equal(row.durationMs,p.durationMs);
  assert.equal(row.audio.path,join(dirname(h.recordingManifest.path),p.file.replace(/\.mp4$/,'.m4a')));
  assert.equal(row.audio.sha256,audit.portraits[h.fallbackPortraitId].speech[row.id].sidecarSha256);
  await verify(row.audio);bytes+=row.audio.bytes;
 }
 const profile=heroineDialogueProfile({speech:h.speech});
 same(profile.entries.map(x=>x.id),[...signed,...text].map(x=>x.id));
 assert.equal(profile.entries.filter(x=>x.kind==='recorded').length,53);
 assert.equal(profile.entries.filter(x=>x.kind==='text').length,127);
 return {result:'VOICE_HANDOFF_PASS',candidateId:h.candidateId,activationAllowed:false,reserve:h.fallbackPortraitId,voice:h.voice,recordings:ids.size,recordingBytes:bytes,authoredTexts:text.length,newScenarioTexts:63,goalUnrecorded:60,profile:profile.id};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{const receipt=await validateVoiceHandoff();
  if(process.argv[2]){const data=JSON.parse(await readFile(process.argv[2],'utf8'));const candidate=candidateVoiceDescriptor(data.plannedActiveDescriptor??data);receipt.prospectiveDescriptor={...candidate,activationAllowed:false};}
  console.log(JSON.stringify(receipt,null,2));
 }catch(error){console.error('VOICE_HANDOFF_FAIL:',error.message);process.exitCode=1;}
}
