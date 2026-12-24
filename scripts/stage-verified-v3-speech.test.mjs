import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {planVerifiedV3Speech} from './stage-verified-v3-speech.mjs';

import {videoCompanionSourceIds} from './video-companion-output.mjs';
const ids=['mira-2']; // frozen historical signed V3 proof, not a release selection
const stage=(out,src)=>planVerifiedV3Speech(out,src,ids);
const states=['listen','think','smile','empathy','greet','farewell'];
const state=Buffer.alloc(64,2),video=Buffer.alloc(65,3),audio=Buffer.alloc(66,4);
const hash=b=>createHash('sha256').update(b).digest('hex');
async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'verified-v3-test-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const src=join(root,'src'),out=join(root,'dist');
  const audit={score:{matches:2503,events:3480,releaseScorePass:true},portraits:{}};
  for(const id of videoCompanionSourceIds){
    const srcDir=join(src,id), oldDir=join(out,'media-r5','neural-packs','v4',id);
    await mkdir(srcDir,{recursive:true});await mkdir(oldDir,{recursive:true});
    const manifest={version:4,portraitId:id,actor:id.startsWith('mira')?'mira':'mark',width:720,height:1280,assets:{},phrases:[]};
    for(const k of states){
      const f='state-'+k+'.mp4';
      manifest.assets[k]={file:f,bytes:state.length,sha256:hash(state),durationMs:700,voiced:false};
      await writeFile(join(oldDir,f),state);
    }
    const speech={};
    for(let i=0;i<53;i++){
      const id='line-'+i,file=id+'.mp4',tier=i>=23?{tier:'background'}:{};
      manifest.phrases.push({file,id,text:'Привіт!',tags:[],bytes:video.length,sha256:hash(video),durationMs:1000,...tier});
      speech[id]={sha256:hash(video),sidecarSha256:hash(audio),frames:25,wavePackets:44};
      await writeFile(join(srcDir,file),video);
      await writeFile(join(srcDir,id+'.m4a'),audio);
    }
    const body=JSON.stringify(manifest);
    await writeFile(join(srcDir,'manifest.json'),body);await writeFile(join(oldDir,'manifest.json'),body);
    audit.portraits[id]={manifestBytes:Buffer.byteLength(body),silentStates:6,speech,
      totalBytes:Buffer.byteLength(body)+states.length*state.length+53*(video.length+audio.length)};
  }
  const auditPath=join(src,'audit.json');
  await writeFile(auditPath,JSON.stringify(audit));
  return {src,out,audit,auditPath};
}

test('published V3 package is exact paired media with existing R5 states, no copies of state clips',async t=>{
  const {src,out}=await fixture(t);
  const disabled=videoCompanionSourceIds.filter(id=>!ids.includes(id));
  // The checked provenance receipt still has the full authored inventory,
  // but a release must not open/copy unavailable disabled media.
  for(const id of disabled)await rm(join(src,id),{recursive:true});
  const x=await stage(out,src);
  for(const id of disabled)await assert.rejects(readFile(join(out,x.path,id,'speech.json')),error=>error.code==='ENOENT');
  assert.match(x.path,/^media-r6-v3-[0-9a-f]{16}\/$/);
  assert.deepEqual(Object.keys(x.portraits),ids);
  for(const id of ids){
    const published=join(out,x.path,id);
    const meta=await readFile(join(published,'speech.json'));
    assert.equal(x.portraits[id].sha256,hash(meta));
    assert.deepEqual(await readFile(join(published,'line-0.mp4')),video);
    assert.deepEqual(await readFile(join(published,'line-0.m4a')),audio);
    await assert.rejects(readFile(join(published,'state-listen.mp4')),e=>e.code==='ENOENT');
  }
});

test('release refuses score below 70%, changed source AAC and changed stock silent states',async t=>{
  const {src,out,audit,auditPath}=await fixture(t);
  audit.score.matches=2435;
  await writeFile(auditPath,JSON.stringify(audit));
  await assert.rejects(stage(out,src),/independent audit missing/);
  audit.score.matches=2503;
  await writeFile(auditPath,JSON.stringify(audit));
  const audioPath=join(src,'mira-2','line-0.m4a');
  await writeFile(audioPath,Buffer.alloc(audio.length,8));
  await assert.rejects(stage(out,src),/media mismatch.*line-0.m4a/);
  await writeFile(audioPath,audio);
  await writeFile(join(out,'media-r5','neural-packs','v4','mira-2','state-listen.mp4'),Buffer.alloc(state.length,6));
  await assert.rejects(stage(out,src),/media mismatch.*state-listen.mp4/);
});

test('uses the exact unmodified R5 bytes emitted by this build rather than duplicating old audit states',async t=>{
  const {src,out}=await fixture(t);
  const old=join(out,'media-r5','neural-packs','v4','mira-2');
  const path=join(old,'manifest.json');
  const data=JSON.parse(await readFile(path,'utf8'));
  const r=data.assets.listen;
  const encoded=Buffer.alloc(state.length+40,7);
  r.sha256=hash(encoded);r.bytes=encoded.length;
  await writeFile(join(old,r.file),encoded);
  await writeFile(path,JSON.stringify(data));
  const x=await stage(out,src);
  assert.deepEqual(await readFile(join(old,r.file)),encoded);
  assert.equal(Object.keys(x.portraits).length,ids.length);
});
