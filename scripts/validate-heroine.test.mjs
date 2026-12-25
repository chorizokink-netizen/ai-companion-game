import signedUk from '../shared/heroine-signed-uk.json' with {type:'json'};
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile,symlink} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {heroineBudget,requiredStates,requiredTransitions,requiredPhraseIds,validateHeroine,inspectHeroineMedia,heroineEvidenceTemplate} from './validate-heroine.mjs';

// Files below are inert fixture descriptors (NOT playable or generated media).
// Every successful technical result is an injected probe/decode stub; the
// real CLI is never allowed to mistake these fixtures for a live heroine.
const sha=b=>createHash('sha256').update(b).digest('hex');
const actor='mira',portraitId='heroine-example';
const expected={id:portraitId,actor,voice:{model:'uk_UA-ukrainian_tts-medium',speaker:'lada',speakerId:0}};
const durationMs=1200;
const aStream=()=>({codec_type:'audio',codec_name:'aac',sample_rate:'48000',channels:1,start_time:'0',duration:'1.2'});
const vStream=()=>({codec_type:'video',codec_name:'h264',width:1080,height:1920,pix_fmt:'yuv420p',sample_aspect_ratio:'1:1',avg_frame_rate:'25/1',r_frame_rate:'25/1',start_time:'0',duration:'1.2'});
const inspect={
  async probe(path){const voiced=path.includes('/say-'),audio=path.endsWith('.m4a');return {streams:audio?[aStream()]:[vStream(),...(voiced?[aStream()]:[])],format:{duration:'1.2',format_name:'mov,mp4,m4a,3gp,3g2,mj2'}};},
  async frames(){return {count:30,unique:28};},
  async audio(){return {packets:['SHA256:'+'1'.repeat(64),'SHA256:'+'2'.repeat(64)],packetPts:[0,1024/48000],pcmSha256:'8'.repeat(64),samples:57600,peak:.5,rms:.1,nonzero:35000,clipped:0};}
};
async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'heroine-validator-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const manifestPath=join(dir,'manifest.json'),evidencePath=join(dir,'qa.json');
  const manifest={version:5,portraitId,actor,width:1080,height:1920,voiceProfile:{model:expected.voice.model,speaker:'Lada',sid:0},assets:{},transitions:{},phrases:[]};
  const descriptor=async(file)=>{const bytes=Buffer.alloc(file.endsWith('.m4a')?1500:256);bytes.write('fixture-only-'+file);await writeFile(join(dir,file),bytes);return {file,bytes:bytes.length,sha256:sha(bytes)};};
  const rows=[];
  for(const [keys,dest,prefix] of [[requiredStates,manifest.assets,'state'],[requiredTransitions,manifest.transitions,'transition']]){
    for(const id of keys){const clip={...(await descriptor(`${prefix}-${id}.mp4`)),durationMs,voiced:false};dest[id]=clip;rows.push({key:`${prefix}:${id}`,clip});}
  }
  for(const [index,id] of requiredPhraseIds(actor).entries()){
    const clip={...(await descriptor('say-'+id+'.mp4')),audio:await descriptor('say-'+id+'.m4a'),durationMs,voiced:true,id,text:signedUk[index].text,subtitle:signedUk[index].text,tags:signedUk[index].tags,...(index>=23?{tier:'background'}:{})};
    manifest.phrases.push(clip);rows.push({key:'phrase:'+id,clip});
  }
  const evidence={schema:1,portraitId,manifestSha256:null,visual:{method:'human-av-review',reviewer:'Fixture reviewer (not evidence)',reviewedAt:'2026-12-24T00:00:00Z',clips:{}},memory:[]};
  for(const {key,clip} of rows)evidence.visual.clips[key]={videoSha256:clip.sha256,result:'PASS',fullPlayback:true,identityConsistent:true,naturalMotion:true,noVisualDefects:true,...(clip.voiced?{audioSha256:clip.audio.sha256,heardText:clip.text,subtitlesMatch:true,lipSync:'PASS',naturalMouth:true}:{})};
  for(const profile of ['iPhone 13','iPhone SE']){
    const samples=Array.from({length:21},(_,i)=>({elapsedMs:i*30_000,bytes:200_000_000+(i===10?70_000_000:i*500_000),processes:3,measured:3}));
    evidence.memory.push({profile,scope:'candidate-master-media',engine:'webkit',browserVersion:'Fixture',physicalDevice:false,portraitId,manifestSha256:null,metric:'Linux browser descendant tree PSS (KiB × 1024)',durationMs:600_000,successfulTurns:45,crashes:0,stuck:0,jsErrors:[],renderedFrames:1000,samples,observedVideoSha256:Object.fromEntries(rows.map(r=>[r.key,r.clip.sha256]))});
  }
  async function save({bind=true}={}){const data=Buffer.from(JSON.stringify(manifest));await writeFile(manifestPath,data);if(bind){evidence.manifestSha256=sha(data);for(const r of evidence.memory)r.manifestSha256=sha(data);}await writeFile(evidencePath,JSON.stringify(evidence));}
  async function validate(opts={}){return validateHeroine(manifestPath,{evidencePath,expected,inspect,...opts});}
  await save();return {dir,manifestPath,evidencePath,manifest,evidence,rows,save,validate};
}
const failure = (result,name,pattern)=>{assert.equal(result.pass,false);const row=result.checks.find(c=>c.name===name);assert.equal(row?.pass,false,JSON.stringify(result));assert.match(row.error,pattern);};

test('valid injected future-heroine contract: all clips, audio, reviews, bounds, 2 profiles',async t=>{
  const f=await fixture(t);const result=await f.validate();assert.equal(result.pass,true,JSON.stringify(result));
  assert.equal(result.checks[0].detail.voiced,53);assert.equal(result.checks[0].detail.clips,65);
  assert.equal(result.checks.filter(row=>row.name.startsWith('phrase:')).length,53);
  const mem=result.checks.find(row=>row.name==='10-minute WebKit memory').detail;
  assert.equal(mem.length,2);assert.equal(mem[0].deltaBytes,10_000_000);assert.equal(mem[0].peakGrowthBytes,70_000_000);
});
test('old 720p, missing transition, reordered phrases, subtitle mismatch, unsafe tag fail closed',async t=>{
  const f=await fixture(t);
  const mutations=[
    [()=>{f.manifest.width=720;},()=>{f.manifest.width=1080;},/1080x1920/],
    [()=>{f.gap=f.manifest.transitions['speak-to-listen'];delete f.manifest.transitions['speak-to-listen'];},()=>{f.manifest.transitions['speak-to-listen']=f.gap;},/transition/],
    [()=>{[f.manifest.phrases[0],f.manifest.phrases[1]]=[f.manifest.phrases[1],f.manifest.phrases[0]];},()=>{[f.manifest.phrases[0],f.manifest.phrases[1]]=[f.manifest.phrases[1],f.manifest.phrases[0]];},/runtime order/],
    [()=>{f.manifest.phrases[0].subtitle='Інше.';},()=>{f.manifest.phrases[0].subtitle=f.manifest.phrases[0].text;},/subtitle/],
    [()=>{f.manifest.phrases[0].tags=['../'];},()=>{f.manifest.phrases[0].tags=['test'];},/tags/]
  ];
  for(const [change,restore,reason] of mutations){change();await f.save();failure(await f.validate(),'manifest',reason);restore();}
});
test('generated QA skeleton cannot pass or masquerade as an independent review/measurement',async t=>{
  const f=await fixture(t);const skeleton=await heroineEvidenceTemplate(f.manifestPath);
  assert.equal(skeleton.visual.clips['phrase:hello'].result,'UNREVIEWED');assert.equal(skeleton.visual.clips['phrase:hello'].heardText,null);assert.equal(skeleton.memory[0].samples.length,0);
  await writeFile(f.evidencePath,JSON.stringify(skeleton));failure(await f.validate(),'visual lip-sync and text review',/review required/);
});
test('config identity and speaker cannot silently differ',async t=>{
  const f=await fixture(t);f.manifest.voiceProfile.sid=1;await f.save();failure(await f.validate(),'manifest',/voice/);
});
test('declared per-file, startup and unlisted payload budgets',async t=>{
  const f=await fixture(t);let p=f.manifest.phrases[0];p.bytes=heroineBudget.fileBytes+1;await f.save();failure(await f.validate(),'manifest',/video descriptor/);p.bytes=256;
  for(const clip of Object.values(f.manifest.assets))clip.bytes=heroineBudget.fileBytes;await f.save();failure(await f.validate(),'inventory and declared size',/startup pack/);
  for(const clip of Object.values(f.manifest.assets))clip.bytes=256;await f.save();await writeFile(join(f.dir,'unlisted.mp4'),'fixture');failure(await f.validate(),'inventory and declared size',/unlisted/);
});
test('manifest lies about source size: ffprobe 720p rejected before decode',async t=>{
  const f=await fixture(t);let decodedIdle=false;
  const tools={...inspect,probe:async path=>{const out=await inspect.probe(path);if(path.endsWith('/state-idle.mp4')){out.streams[0].width=720;out.streams[0].height=1280;}return out;},frames:async path=>{if(path.endsWith('/state-idle.mp4'))decodedIdle=true;return inspect.frames(path);}};
  failure(await f.validate({inspect:tools}),'state:idle',/ffprobe/);assert.equal(decodedIdle,false);
});
test('frozen frames and unexpected silent-state AAC track rejected',async t=>{
  const f=await fixture(t);let tools={...inspect,frames:async path=>path.endsWith('/state-idle.mp4')?{count:30,unique:1}:inspect.frames(path)};
  failure(await f.validate({inspect:tools}),'state:idle',/frozen/);
  tools={...inspect,probe:async path=>{const out=await inspect.probe(path);if(path.endsWith('/state-idle.mp4'))out.streams.push(aStream());return out;}};
  failure(await f.validate({inspect:tools}),'state:idle',/silent state/);
});
test('clip hash, missing audio, wrong embedded vs sidecar AAC rejected',async t=>{
  const f=await fixture(t);const first=f.manifest.phrases[0];await writeFile(join(f.dir,first.file),Buffer.alloc(first.bytes,255));failure(await f.validate(),'phrase:hello',/SHA-256/);
  // Restore fixture, then independently check missing sidecar and changed packet.
  const bytes=Buffer.alloc(first.bytes);bytes.write('fixture-only-'+first.file);await writeFile(join(f.dir,first.file),bytes);
  const sidePath=join(f.dir,first.audio.file),side=await readFile(sidePath);await rm(sidePath);failure(await f.validate(),'phrase:hello',/ENOENT/);await writeFile(sidePath,side);
  const tools={...inspect,audio:async path=>{const a=await inspect.audio(path);if(path.endsWith('/say-hello.m4a'))a.packets[0]='SHA256:'+'4'.repeat(64);return a;}};
  failure(await f.validate({inspect:tools}),'phrase:hello',/embedded AAC differs/);
});
test('zero PCM, clipped PCM and excessive A/V drift rejected',async t=>{
  const f=await fixture(t);
  for(const variant of [{peak:0,nonzero:0,rms:0},{peak:1,clipped:50}]){
    const tools={...inspect,audio:async path=>({...await inspect.audio(path),...(path.endsWith('/say-hello.mp4')?variant:{})})};
    failure(await f.validate({inspect:tools}),'phrase:hello',/silent, clipped/);
  }
  const tools={...inspect,probe:async path=>{const out=await inspect.probe(path);if(path.endsWith('/say-hello.mp4'))out.streams[1].duration='0.8';return out;}};
  failure(await f.validate({inspect:tools}),'phrase:hello',/duration differs/);
});
test('stale evidence, failed/missing manual lipsync and changed heard text cannot pass',async t=>{
  const f=await fixture(t);f.evidence.manifestSha256='f'.repeat(64);await f.save({bind:false});failure(await f.validate(),'evidence identity',/not bound/);
  f.evidence.visual.clips['phrase:hello'].lipSync='FAIL';await f.save();failure(await f.validate(),'visual lip-sync and text review',/lip-sync/);
  const proof=f.evidence.visual.clips['phrase:hello'];proof.lipSync='PASS';proof.heardText='Інший текст.';await f.save();failure(await f.validate(),'visual lip-sync and text review',/transcript/);
  delete f.evidence.visual.clips['state:idle'];await f.save();failure(await f.validate(),'visual lip-sync and text review',/every exact clip/);
});
test('memory over budget, missing process sample, wrong candidate hash, missing iPhone cannot pass',async t=>{
  const f=await fixture(t);const run=f.evidence.memory[0];const last=run.samples.at(-1),old=last.bytes;
  last.bytes=run.samples[0].bytes+50_000_001;await f.save();failure(await f.validate(),'10-minute WebKit memory',/exceeds 50 MB/);last.bytes=old;
  run.samples[1].measured=2;await f.save();failure(await f.validate(),'10-minute WebKit memory',/incomplete PSS/);run.samples[1].measured=3;
  run.observedVideoSha256['state:listen']='e'.repeat(64);await f.save();failure(await f.validate(),'10-minute WebKit memory',/clip hashes/);run.observedVideoSha256['state:listen']=f.manifest.assets.listen.sha256;
  run.samples.splice(2,1);await f.save();failure(await f.validate(),'10-minute WebKit memory',/insufficient/);f.evidence.memory.pop();await f.save();failure(await f.validate(),'10-minute WebKit memory',/two WebKit/);
});
test('missing QA file and symlink payload fail; CLI returns a clear FAIL code',async t=>{
  const f=await fixture(t);await rm(f.evidencePath);failure(await f.validate(),'evidence identity',/ENOENT/);
  await f.save();if(process.platform!=='win32'){await symlink(join(f.dir,'state-idle.mp4'),join(f.dir,'evil.mp4'));failure(await f.validate(),'inventory and declared size',/unlisted/);}
  const old=resolve('assets-src/neural-video/neural-packs/v4/mira-2/manifest.json');
  const cli=spawnSync(process.execPath,['scripts/validate-heroine.mjs',old],{encoding:'utf8'});
  assert.equal(cli.status,1,cli.stderr);assert.match(cli.stdout,/\nFAIL\s*$/u);assert.match(cli.stdout,/1080x1920/);
});
// Use an authorized existing clip for a real tool check when available.
// This does not certify its visual quality or candidate readiness; it only
// checks that the actual ffprobe/FFmpeg helper reads existing full-HD media.
test('real existing full-HD fixture decodes using actual tools (no new media)',async t=>{
  if(spawnSync('ffprobe',['-version'],{stdio:'ignore'}).status!==0||spawnSync('ffmpeg',['-version'],{stdio:'ignore'}).status!==0){t.skip('ffmpeg tools absent; production CLI fails closed');return;}
  const existing=resolve('status/review/neural-v3/resolution/mira-1-1080.mp4');
  const meta=await inspectHeroineMedia.probe(existing);assert.equal(meta.streams[0].width,1080);assert.equal(meta.streams[0].height,1920);
  const frames=await inspectHeroineMedia.frames(existing);assert.equal(frames.count,270);assert.ok(frames.unique>1);
  const audio=await inspectHeroineMedia.audio(existing);assert.ok(audio.samples>0);assert.ok(audio.packets.length>0);assert.ok(audio.nonzero>0);
});

test('new native 30 fps is verified explicitly without changing legacy default',async t=>{
 const f=await fixture(t);f.manifest.fps=30;await f.save();
 const tools={...inspect,probe:async path=>{const r=await inspect.probe(path);for(const stream of r.streams)if(stream.codec_type==='video'){stream.avg_frame_rate='30/1';stream.r_frame_rate='30/1';}return r;},frames:async(path,fps)=>{assert.equal(fps,30);return {count:36,unique:34};}};
 const result=await f.validate({inspect:tools});assert.equal(result.pass,true,JSON.stringify(result));assert.equal(result.checks[0].detail.fps,30);
 failure(await f.validate(),'state:idle',/expected 30 fps/);
 f.manifest.fps=60;await f.save();failure(await f.validate(),'manifest',/30 fps/);
});

