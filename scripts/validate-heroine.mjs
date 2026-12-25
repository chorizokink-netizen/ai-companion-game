// A future-pack gate. This is intentionally separate from the current 720p
// player's release gates. Running it never stages or activates a character.
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {lstat, readFile, readdir} from 'node:fs/promises';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import signedUk from '../shared/heroine-signed-uk.json' with {type:'json'};

export const heroineBudget = Object.freeze({width:1080,height:1920,fps:25,
  fileBytes:2*1024*1024,startupBytes:12_000_000,totalBytes:32_000_000,
  memoryGrowthBytes:50_000_000,memoryDurationMs:600_000,memoryMaxSampleGapMs:30_000,memoryTurns:45});
export const requiredStates = Object.freeze(['idle','listen','speak','think','smile','empathy','greet','farewell']);
export const requiredTransitions = Object.freeze(['idle-to-listen','listen-to-idle','listen-to-speak','speak-to-listen']);
const coreIds = Object.freeze('hello hi aha yes no understand listening how-are-you how-day thank-you please okay of-course good great sorry hard-day together see-you bye good-night intro-day intro-night'.split(' '));
const richSuffixes = Object.freeze('general-01 goodbye-01 weather-01 wellbeing-01 food-01 joke-01 persona-01 work-01 sleep-01 relationships-01 sadness-01 food-02 weather-02 general-02 joy-01 loneliness-01 study-01 tired-01 goodbye-02 joke-02 joy-02 loneliness-02 loneliness-03 persona-02 relationships-02 relationships-03 study-02 tired-02 work-02 clarify-01'.split(' '));
export const requiredPhraseIds = actor=>[...coreIds,...richSuffixes.map(s=>`rich-${actor}-${s}`)];
const safePortrait = /^(?:heroine-[a-z0-9]+|mira-[1-9][0-9]*)$/u;
const safeMovie = /^[a-z0-9][a-z0-9-]{0,55}\.mp4$/u;
const safeAudio = /^[a-z0-9][a-z0-9-]{0,55}\.m4a$/u;
const safeTag = /^[\p{L}\p{M}][\p{L}\p{M} -]{0,29}$/u;
const digest = /^[a-f0-9]{64}$/u;
const sha = data=>createHash('sha256').update(data).digest('hex');
const plain = v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const text = v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=160;
const canonical = v=>typeof v==='string'?v.normalize('NFC'):v;
const exactText = (a,b)=>text(a)&&text(b)&&canonical(a)===canonical(b);
const exactKeys = (obj,keys)=>plain(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const finite = n=>typeof n==='number'&&Number.isFinite(n);
const int = n=>Number.isSafeInteger(n)&&n>=0;
const close = (a,b,tolerance)=>finite(a)&&finite(b)&&Math.abs(a-b)<=tolerance+1e-8;
const fail = msg=>{throw Error(msg);};
const requireThat = (condition,msg)=>{if(!condition)fail(msg);};
const execute = promisify(execFile);

async function command(exe,args,{encoding='utf8',timeout=120_000,maxBuffer=16*1024*1024}={}){
  const result=await execute(exe,args,{encoding,timeout,maxBuffer,windowsHide:true});
  return result.stdout;
}
async function probe(path){
  return JSON.parse(await command('ffprobe',['-v','error','-show_streams','-show_format','-of','json',path]));
}
async function frames(path){
  // Decode every input frame, never render a replacement. Scale only the
  // diagnostic checksums for cheap freeze detection, not the source pixels.
  const data=await command('ffmpeg',['-hide_banner','-v','error','-xerror','-threads','2','-copyts','-i',path,
    '-map','0:v:0','-vf','scale=72:128','-an','-fps_mode','passthrough','-enc_time_base','-1','-threads','1','-f','framemd5','-']);
  const timeBase=data.match(/^#tb\s+0:\s*(\d+)\/(\d+)\r?$/mu);
  requireThat(timeBase&&Number(timeBase[1])>0&&Number(timeBase[2])>0,'missing decoded source video timebase');
  const numerator=Number(timeBase[1]),denominator=Number(timeBase[2]);
  const rows=data.split(/\r?\n/u).filter(line=>/^\d+\s*,/u.test(line)).map(line=>line.split(',').map(s=>s.trim()));
  requireThat(rows.length>=2,'fewer than two decoded frames');
  for(const [i,row] of rows.entries())requireThat(Number(row[2])*numerator*heroineBudget.fps===i*denominator&&Number(row[3])*numerator*heroineBudget.fps===denominator&&/^[a-f0-9]{32}$/u.test(row[5]),'non-contiguous 40ms decoded frame timeline');
  return {count:rows.length,unique:new Set(rows.map(r=>r[5])).size};
}
async function audio(path){
  const [packetJson,pcm] = await Promise.all([
    command('ffprobe',['-v','error','-select_streams','a:0','-show_packets','-show_data_hash','sha256','-show_entries','packet=data_hash,pts_time','-of','json',path]),
    command('ffmpeg',['-hide_banner','-v','error','-xerror','-i',path,'-map','0:a:0','-vn','-c:a','pcm_f32le','-f','f32le','-'],{encoding:'buffer'})]);
  const packetRows=JSON.parse(packetJson).packets;
  const packets=packetRows?.map(row=>row.data_hash),packetPts=packetRows?.map(row=>Number(row.pts_time));
  requireThat(Array.isArray(packets)&&packets.length>0&&packets.every(v=>/^SHA256:[a-f0-9]{64}$/u.test(v)),'missing AAC packet hashes');
  requireThat(pcm.length%4===0&&pcm.length>=4800*4,'missing decoded PCM');
  let peak=0,energy=0,nonzero=0,clipped=0;
  for(let i=0;i<pcm.length;i+=4){
    const v=pcm.readFloatLE(i); requireThat(finite(v),'non-finite sample');
    const amp=Math.abs(v);peak=Math.max(peak,amp);energy+=v*v;
    if(amp>=1e-4)nonzero++;
    if(amp>=0.99999)clipped++;
  }
  return {packets,packetPts,pcmSha256:sha(pcm),samples:pcm.length/4,peak,rms:Math.sqrt(energy/(pcm.length/4)),nonzero,clipped};
}
export const inspectHeroineMedia = Object.freeze({probe,frames,audio});
function checkVideo(data,decoded,clip){
  const video=data.streams?.filter(s=>s.codec_type==='video')??[];
  const aud=data.streams?.filter(s=>s.codec_type==='audio')??[];
  requireThat(video.length===1&&data.streams.length===1+aud.length,'expected exactly one video track and no auxiliary streams');
  requireThat((data.format?.format_name??'').split(',').includes('mp4'),'expected MP4 container');
  const v=video[0];
  requireThat(v.codec_name==='h264'&&v.width===heroineBudget.width&&v.height===heroineBudget.height&&v.pix_fmt==='yuv420p'&&v.sample_aspect_ratio==='1:1','expected H.264 yuv420p square-pixel 1080x1920, not rescaled metadata');
  requireThat(v.avg_frame_rate==='25/1'&&v.r_frame_rate==='25/1','expected 25 fps');
  requireThat(!(v.side_data_list??[]).some(s=>s.rotation), 'rotation metadata would change portrait orientation');
  requireThat(close(Number(v.start_time),0,0.001),'video must start at zero');
  requireThat(close(Number(v.duration)*1000,clip.durationMs,40),'declared video duration does not match ffprobe');
  requireThat(int(decoded.count)&&int(decoded.unique)&&decoded.count===Math.round(clip.durationMs/40)&&decoded.unique>=2&&decoded.unique<=decoded.count,'bad decoded frame count or frozen video');
  requireThat(close(Number(data.format?.duration)*1000,clip.durationMs,80),'container duration mismatch');
  if(clip.voiced){
    requireThat(aud.length===1,'voiced clip must include exactly one AAC track');
    checkAudioStream(aud[0],clip.durationMs);
  }else requireThat(aud.length===0,'silent state/transition contains an audio track');
}
function checkAudioStream(a,durationMs){
  requireThat(a?.codec_name==='aac'&&Number(a.sample_rate)===48000&&a.channels===1,'expected AAC mono 48kHz');
  requireThat(close(Number(a.start_time),0,0.040),'audio start differs from video by >40ms');
  requireThat(close(Number(a.duration)*1000,durationMs,80),'audio/video duration differs by >80ms');
}
function checkPCM(a,durationMs){
  requireThat(Array.isArray(a.packets)&&a.packets.length>0&&a.packets.every(h=>/^SHA256:[a-f0-9]{64}$/u.test(h)),'AAC packet hashes missing');
  requireThat(Array.isArray(a.packetPts)&&a.packetPts.length===a.packets.length&&close(a.packetPts[0],0,0.040)&&a.packetPts.every((pts,i)=>finite(pts)&&(i===0||close(pts-a.packetPts[i-1],1024/48000,1/48000))),'discontinuous AAC packet timeline');
  requireThat(typeof a.pcmSha256==='string'&&digest.test(a.pcmSha256)&&int(a.samples)&&close(a.samples/48,durationMs,80),'decoded audio sample duration/hash mismatch');
  requireThat(finite(a.peak)&&a.peak>=0.015&&a.peak<0.99999&&finite(a.rms)&&a.rms>=0.001&&a.rms<=a.peak&&int(a.nonzero)&&a.nonzero>=Math.min(480,a.samples*.01)&&a.clipped===0,'silent, clipped or invalid decoded speech');
}
export function inspectManifest(value,expected){
  requireThat(plain(value)&&Number.isSafeInteger(value.version)&&value.version>=4,'expected candidate pack manifest version >=4');
  requireThat(typeof value.portraitId==='string'&&value.portraitId.length<=48&&safePortrait.test(value.portraitId)&&value.actor==='mira','candidate must use heroine-<lowercase alnum> or mira-N portraitId and the Mira persona');
  requireThat(value.width===heroineBudget.width&&value.height===heroineBudget.height,'candidate must declare 1080x1920');
  const voice=value.voiceProfile;
  requireThat(plain(voice)&&text(voice.model)&&text(voice.speaker)&&int(voice.sid),'voiceProfile.model/speaker/sid required');
  if(expected){
    requireThat(value.portraitId===expected.id,'candidate portraitId differs from config');
    if(expected.actor!==undefined)requireThat(value.actor===expected.actor,'candidate actor differs from config');
    const configuredVoice=expected.voice;
    requireThat(plain(configuredVoice)&&voice.model===configuredVoice.model&&typeof configuredVoice.speaker==='string'&&voice.speaker.toLowerCase()===configuredVoice.speaker.toLowerCase()&&voice.sid===configuredVoice.speakerId,'candidate voice model/speaker differs from config');
  }
  requireThat(exactKeys(value.assets,requiredStates),'missing or unexpected silent state; expected '+requiredStates.join(', '));
  requireThat(plain(value.transitions)&&requiredTransitions.every(k=>Object.hasOwn(value.transitions,k))&&Object.keys(value.transitions).every(k=>/^[a-z][a-z0-9-]{0,40}$/u.test(k)),'missing required transition; expected '+requiredTransitions.join(', '));
  const expectedIds=requiredPhraseIds(value.actor);
  requireThat(Array.isArray(value.phrases)&&value.phrases.length===expectedIds.length&&new Set(value.phrases.map(p=>p?.id)).size===expectedIds.length&&expectedIds.every((id,i)=>value.phrases[i]?.id===id),'expected all 53 dialogue IDs in runtime order');
  const rows=[];
  for(const [id,clip] of Object.entries(value.assets))rows.push({key:'state:'+id,clip,voiced:false,startup:true});
  for(const [id,clip] of Object.entries(value.transitions))rows.push({key:'transition:'+id,clip,voiced:false,startup:true});
  for(const [index,clip] of value.phrases.entries()){
    const line=signedUk[index];
    const startup=coreIds.includes(clip.id);
    requireThat((startup?clip.tier===undefined:clip.tier==='background'),'invalid dialogue tier '+clip.id);
    requireThat(exactText(clip.text,clip.subtitle),'subtitle does not exactly match dialogue text '+clip.id);
    requireThat(Array.isArray(clip.tags)&&clip.tags.length<=16&&clip.tags.every(tag=>typeof tag==='string'&&safeTag.test(tag)),'invalid dialogue tags '+clip.id);
    requireThat(line.id===clip.id&&exactText(clip.text,line.text)&&JSON.stringify(clip.tags)===JSON.stringify(line.tags),'dialogue differs from signed-uk profile '+clip.id);
    rows.push({key:'phrase:'+clip.id,clip,voiced:true,startup});
  }
  const files=new Set(),videoHashes=new Set();
  for(const row of rows){
    const {clip,key,voiced}=row;
    requireThat(plain(clip)&&typeof clip.file==='string'&&safeMovie.test(clip.file)&&typeof clip.sha256==='string'&&digest.test(clip.sha256)&&int(clip.bytes)&&clip.bytes>=24&&clip.bytes<=heroineBudget.fileBytes,'bad signed video descriptor '+key);
    requireThat(clip.voiced===voiced&&int(clip.durationMs)&&clip.durationMs>=120&&clip.durationMs<=15_000&&clip.durationMs%40===0,'invalid duration/voice flag '+key);
    requireThat(!files.has(clip.file)&&!videoHashes.has(clip.sha256),'duplicate video file or identical video payload '+key);files.add(clip.file);videoHashes.add(clip.sha256);
    if(voiced){
      const a=clip.audio;
      requireThat(plain(a)&&typeof a.file==='string'&&safeAudio.test(a.file)&&a.file===clip.file.replace(/\.mp4$/u,'.m4a')&&typeof a.sha256==='string'&&digest.test(a.sha256)&&int(a.bytes)&&a.bytes>=1024&&a.bytes<=heroineBudget.fileBytes&&!files.has(a.file),'bad signed audio sidecar '+key);
      files.add(a.file);
    }else requireThat(clip.audio===undefined&&clip.text===undefined&&clip.subtitle===undefined,'silent clip declares speech '+key);
  }
  return {rows,files};
}
async function fileBody(path,max){
  const info=await lstat(path);
  requireThat(info.isFile()&&!info.isSymbolicLink()&&info.size>0&&info.size<=max,'not a bounded regular file: '+basename(path));
  return readFile(path);
}
async function signedFile(dir,entry){
  const path=join(dir,entry.file);
  const body=await fileBody(path,heroineBudget.fileBytes);
  requireThat(body.length===entry.bytes,'file size mismatch: '+entry.file);
  requireThat(sha(body)===entry.sha256,'SHA-256 mismatch: '+entry.file);
  return {path,bytes:body.length};
}
async function checkMedia(dir,row,inspect){
  const {clip}=row;
  const video=await signedFile(dir,clip);
  const meta=await inspect.probe(video.path);
  // Resolution, topology and timing first: no expensive decode of a bad pack.
  const vd=meta.streams?.find(s=>s.codec_type==='video');
  requireThat(vd?.width===heroineBudget.width&&vd?.height===heroineBudget.height,'ffprobe: video is not 1080x1920');
  const decoded=await inspect.frames(video.path);
  checkVideo(meta,decoded,clip);
  const result={bytes:video.bytes,frames:decoded.count,uniqueFrames:decoded.unique,videoSha256:clip.sha256};
  if(row.voiced){
    const side=await signedFile(dir,clip.audio);
    const sideMeta=await inspect.probe(side.path);
    requireThat(sideMeta.streams?.length===1&&sideMeta.streams[0].codec_type==='audio'&&(sideMeta.format?.format_name??'').split(',').includes('m4a'),'audio sidecar must be M4A with one audio stream');
    checkAudioStream(sideMeta.streams[0],clip.durationMs);
    requireThat(close(Number(sideMeta.format?.duration)*1000,clip.durationMs,80),'audio sidecar container duration mismatch');
    const [mainAudio,sideAudio]=await Promise.all([inspect.audio(video.path),inspect.audio(side.path)]);
    checkPCM(mainAudio,clip.durationMs);checkPCM(sideAudio,clip.durationMs);
    requireThat(mainAudio.packets.length===sideAudio.packets.length&&mainAudio.packets.every((hash,i)=>hash===sideAudio.packets[i]&&close(mainAudio.packetPts[i],sideAudio.packetPts[i],1/48000))&&mainAudio.pcmSha256===sideAudio.pcmSha256&&mainAudio.samples===sideAudio.samples,'embedded AAC differs from the signed sidecar');
    result.bytes+=side.bytes;result.audioSha256=clip.audio.sha256;result.aacPackets=mainAudio.packets.length;
    result.audioPeak=mainAudio.peak;result.audioRms=mainAudio.rms;
  }
  return result;
}
function checkVisual(evidence,rows){
  const visual=evidence.visual;
  requireThat(plain(visual)&&visual.method==='human-av-review'&&text(visual.reviewer)&&text(visual.reviewedAt)&&finite(Date.parse(visual.reviewedAt)),'explicit full-playback human visual/aural review required');
  requireThat(exactKeys(visual.clips,rows.map(r=>r.key)),'human visual review must cover every exact clip');
  for(const row of rows){
    const {clip,key}=row,proof=visual.clips[key];
    requireThat(plain(proof)&&proof.videoSha256===clip.sha256&&proof.result==='PASS'&&proof.fullPlayback===true&&proof.identityConsistent===true&&proof.naturalMotion===true&&proof.noVisualDefects===true,'visual quality evidence failed or stale: '+key);
    if(row.voiced){
      requireThat(proof.audioSha256===clip.audio.sha256&&exactText(proof.heardText,clip.text)&&proof.subtitlesMatch===true&&proof.lipSync==='PASS'&&proof.naturalMouth===true,'lip-sync/transcript evidence failed or stale: '+key);
    }
  }
  return {reviewer:visual.reviewer,reviewedAt:visual.reviewedAt,reviewedClips:rows.length,assessment:'human visual and aural attestation, not automatic phoneme accuracy'};
}
function checkMemory(evidence,manifestSha,portraitId,rows){
  const {memory}=evidence;
  requireThat(Array.isArray(memory)&&memory.length===2,'two WebKit iPhone profile memory receipts required');
  const profiles=new Set(),summary=[];
  for(const run of memory){
    const profile=run?.profile;
    requireThat(['iPhone 13','iPhone SE'].includes(profile)&&!profiles.has(profile),'missing or duplicate iPhone profile'); profiles.add(profile);
    requireThat(['candidate-master-media','candidate-game'].includes(run.scope)&&run.engine==='webkit'&&text(run.browserVersion)&&run.physicalDevice===false&&run.manifestSha256===manifestSha&&run.portraitId===portraitId,'stale/wrong runtime profile evidence '+profile);
    requireThat(run.metric==='Linux browser descendant tree PSS (KiB × 1024)'&&finite(run.durationMs)&&run.durationMs>=heroineBudget.memoryDurationMs&&int(run.successfulTurns)&&run.successfulTurns>=heroineBudget.memoryTurns&&run.crashes===0&&run.stuck===0&&Array.isArray(run.jsErrors)&&run.jsErrors.length===0&&int(run.renderedFrames)&&run.renderedFrames>0,'incomplete or failed 10-minute runtime evidence '+profile);
    // Bind observed states/replies to this candidate rather than another
    // hero in the same project. Every required state/transition and a
    // minimum of the two greetings plus a reply must have been observed.
    const observed=run.observedVideoSha256;
    requireThat(plain(observed)&&rows.filter(r=>!r.voiced||['phrase:hello','phrase:intro-day','phrase:intro-night'].includes(r.key)).every(r=>observed[r.key]===r.clip.sha256)&&Object.entries(observed).every(([key,hash])=>rows.some(r=>r.key===key&&r.clip.sha256===hash)),'memory evidence missing actual candidate clip hashes '+profile);
    const samples=run.samples;
    requireThat(Array.isArray(samples)&&samples.length>=Math.ceil(heroineBudget.memoryDurationMs/heroineBudget.memoryMaxSampleGapMs)+1,'insufficient full-process PSS samples '+profile);
    let last=null;
    for(const sample of samples){
      requireThat(int(sample?.elapsedMs)&&int(sample?.bytes)&&sample.bytes>0&&int(sample.processes)&&sample.processes>0&&sample.measured===sample.processes,'incomplete PSS sample '+profile);
      if(last!==null)requireThat(sample.elapsedMs>last&&sample.elapsedMs-last<=heroineBudget.memoryMaxSampleGapMs,'missing/malformed PSS interval '+profile);
      last=sample.elapsedMs;
    }
    const start=samples[0],end=samples.at(-1),elapsed=end.elapsedMs-start.elapsedMs;
    requireThat(start.elapsedMs<=1000&&elapsed>=heroineBudget.memoryDurationMs&&end.elapsedMs<=run.durationMs+1000,'PSS measurements do not span a real ten-minute call '+profile);
    const growth=end.bytes-start.bytes,peak=Math.max(...samples.map(s=>s.bytes));
    requireThat(growth<=heroineBudget.memoryGrowthBytes,'end−start memory growth exceeds 50 MB '+profile);
    summary.push({profile,scope:run.scope,elapsedMs:elapsed,successfulTurns:run.successfulTurns,startBytes:start.bytes,endBytes:end.bytes,deltaBytes:growth,peakBytes:peak,peakGrowthBytes:peak-start.bytes});
  }
  return summary;
}

// Create an UNREVIEWED receipt skeleton, not a purported test result. Every
// PASS field is deliberately unset; an independent visual reviewer and a
// real runtime memory sampler must complete it for the exact media. The
// static validator checks receipt completeness and consistency only, not the
// identity of the human reviewer nor whether an external sampler was honest.
export async function heroineEvidenceTemplate(manifestPath){
  const raw=await fileBody(resolve(manifestPath),48*1024),manifest=JSON.parse(raw.toString('utf8'));
  const {rows}=inspectManifest(manifest);
  const manifestSha256=sha(raw),portraitId=manifest.portraitId;
  return {schema:1,portraitId,manifestSha256,
    visual:{method:'human-av-review',reviewer:null,reviewedAt:null,
      clips:Object.fromEntries(rows.map(({key,clip,voiced})=>[key,{videoSha256:clip.sha256,result:'UNREVIEWED',fullPlayback:false,identityConsistent:false,naturalMotion:false,noVisualDefects:false,
        ...(voiced?{audioSha256:clip.audio.sha256,heardText:null,subtitlesMatch:false,lipSync:'UNREVIEWED',naturalMouth:false}:{})}]))},
    memory:['iPhone 13','iPhone SE'].map(profile=>({profile,scope:null,engine:'webkit',browserVersion:null,physicalDevice:false,portraitId,manifestSha256,
      metric:'Linux browser descendant tree PSS (KiB × 1024)',durationMs:null,successfulTurns:null,crashes:null,stuck:null,jsErrors:null,renderedFrames:null,
      observedVideoSha256:{},samples:[]}))};
}

// Dependency injection exists for deterministic tests only. CLI always uses
// actual ffprobe, FFmpeg and on-disk files; missing tools/evidence fail closed.
export async function validateHeroine(manifestPath,{evidencePath=join(dirname(resolve(manifestPath)),'qa.json'),expected,inspect=inspectHeroineMedia}={}){
  const checks=[];
  const add=async(name,fn)=>{
    try{const detail=await fn();checks.push({name,pass:true,...(detail===undefined?{}:{detail})});return detail;}
    catch(e){checks.push({name,pass:false,error:e instanceof Error?e.message:String(e)});return undefined;}
  };
  let manifest,manifestSha,dir,rawBytes;
  const inventory=await add('manifest',async()=>{
    dir=dirname(resolve(manifestPath));
    const raw=await fileBody(resolve(manifestPath),48*1024);rawBytes=raw.length;manifestSha=sha(raw);manifest=JSON.parse(raw.toString('utf8'));
    return inspectManifest(manifest,expected);
  });
  if(!inventory)return {schema:1,pass:false,checks};
  const {rows,files}=inventory;
  // Keep the summary serializable and small; inventory internal Set is not a
  // public receipt; each signed media result is emitted by its own check.
  checks[0].detail={portraitId:manifest.portraitId,manifestSha256:manifestSha,clips:rows.length,voiced:manifest.phrases.length,files:files.size};
  await add('inventory and declared size',async()=>{
    let total=rawBytes,startup=rawBytes;
    for(const row of rows){const bytes=row.clip.bytes+(row.voiced?row.clip.audio.bytes:0);total+=bytes;if(row.startup)startup+=bytes;}
    requireThat(total<=heroineBudget.totalBytes,'candidate exceeds total 32 MB pack budget');
    requireThat(startup<=heroineBudget.startupBytes,'startup pack exceeds 12 MB budget');
    const expected=new Set([basename(manifestPath),...files]);
    // qa.json (or explicit path in this directory) is review evidence, not
    // packaged media. Extra clips, directories or metadata cannot evade cap.
    if(dirname(resolve(evidencePath))===dir)expected.add(basename(evidencePath));
    for(const entry of await readdir(dir,{withFileTypes:true})){
      requireThat(!entry.isSymbolicLink()&&entry.isFile()&&expected.has(entry.name),'unlisted candidate payload: '+entry.name);
    }
    return {declaredTotalBytes:total,declaredStartupBytes:startup};
  });
  // Fail fast on size/inventory errors. Never decode extra or massive files.
  if(checks.at(-1).pass){
    let total=rawBytes,startup=rawBytes,allMedia=true;
    for(const row of rows){
      const checked=await add(row.key,()=>checkMedia(dir,row,inspect));
      if(!checked){allMedia=false;continue;}
      total+=checked.bytes;if(row.startup)startup+=checked.bytes;
    }
    await add('actual pack size',()=>{
      requireThat(allMedia,'cannot certify size until every signed file passes');
      requireThat(total<=heroineBudget.totalBytes&&startup<=heroineBudget.startupBytes,'actual pack exceeds size budget');
      return {totalBytes:total,startupBytes:startup};
    });
  }
  const evidence=await add('evidence identity',async()=>{
    const value=JSON.parse((await fileBody(resolve(evidencePath),2*1024*1024)).toString('utf8'));
    requireThat(value?.schema===1&&value.manifestSha256===manifestSha&&value.portraitId===manifest.portraitId,'QA evidence not bound to exact candidate manifest SHA-256 and portraitId');
    return value;
  });
  if(evidence){
    checks.at(-1).detail={manifestSha256:manifestSha,portraitId:manifest.portraitId};
    await add('visual lip-sync and text review',()=>checkVisual(evidence,rows));
    await add('10-minute WebKit memory',()=>checkMemory(evidence,manifestSha,manifest.portraitId,rows));
  }
  return {schema:1,manifestSha256:manifestSha,portraitId:manifest.portraitId,pass:checks.every(c=>c.pass),checks};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const [manifest,flag,evidence,...extra]=process.argv.slice(2);
    let result;
    if(manifest==='--phone'){
      requireThat(flag&&!evidence&&!extra.length,'usage: node scripts/validate-heroine.mjs --phone <phone-intake.json>');
      const {validatePhoneIntake}=await import('./validate-heroine-phone.mjs');
      result=await validatePhoneIntake(JSON.parse(await readFile(flag,'utf8')));
    }else{
      requireThat(manifest&&(!flag||(flag==='--evidence'&&evidence&&!extra.length)),'usage: node scripts/validate-heroine.mjs <manifest.json> [--evidence <qa.json>]');
      result=await validateHeroine(manifest,evidence?{evidencePath:evidence}:undefined);
    }
    console.log(JSON.stringify(result,null,2));
    console.log(result.pass?'PASS':'FAIL');
    process.exitCode=result.pass?0:1;
  }catch(e){console.error(e.message);console.log('FAIL');process.exitCode=1;}
}
