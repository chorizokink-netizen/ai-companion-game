// Inactive intake for the owner's face #6; never edits ACTIVE_HEROINE or assets.
// Source review and master validation are prerequisites, not release acceptance.
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {lstat,readFile,readdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {ACTIVE_HEROINE,assertHeroineConfig} from '../shared/heroine-config.mjs';
import {validateHeroine} from './validate-heroine.mjs';
const exec=promisify(execFile),sha=b=>createHash('sha256').update(b).digest('hex');
const check=(x,msg)=>{if(!x)throw Error(msg);};
const isSHA=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const safeImage=/^[a-z0-9][a-z0-9-]{0,55}\.(?:png|webp|jpg|jpeg)$/;
export const HEROINE6_ROOT='assets-src/heroine-candidates/heroine-6';
export const selection=Object.freeze({portraitId:'heroine-6',faceNumber:6,description:'Шатенка з довгим світло-коричневим волоссям із проділом, зелено-сірими очима, веснянками, у бежевому светрі',masterWidth:1080,masterHeight:1920,masterFPS:30,originalPortraitReserved:'mira-2'});
const readable=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=250;
async function regular(path,max){const st=await lstat(path);check(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&st.size<=max,'missing/unsafe/oversize file '+path);return readFile(path);}
export function validateSourceDescriptor(source){
 check(source?.schema===1&&source.portraitId===selection.portraitId&&source.faceNumber===6,'wrong source identity/face number');
 check(source.width===1080&&source.height===1920,'source must be 1080x1920');
 check(Array.isArray(source.mouthPoses)&&source.mouthPoses.length===8,'exactly eight mouth poses required');
 const files=[source.portrait,...source.mouthPoses];
 check(files.every(x=>x&&safeImage.test(x.file)&&Number.isSafeInteger(x.bytes)&&x.bytes>0&&x.bytes<=16*1024*1024&&isSHA(x.sha256)),'bad image file/hash/bytes');
 check(new Set(source.mouthPoses.map(x=>x.file)).size===8&&new Set(source.mouthPoses.map(x=>x.sha256)).size===8,'duplicate mouth-pose content');
 const neutral=source.mouthPoses.find(x=>x.file===source.portrait.file);if(neutral)check(neutral.sha256===source.portrait.sha256&&neutral.bytes===source.portrait.bytes,'inconsistent reused neutral portrait');
 check(source.mouthPoses.every(x=>readable(x.id)&&readable(x.label))&&new Set(source.mouthPoses.map(x=>x.id)).size===8&&new Set(source.mouthPoses.map(x=>x.label)).size===8,'eight distinct labeled mouth poses required');
 const r=source.review;
 check(r?.method==='human-source-review'&&readable(r.reviewer)&&Number.isFinite(Date.parse(r.reviewedAt))&&r.portraitSha256===source.portrait.sha256,'independent portrait review missing/stale');
 check(r.identityMatchesOwnerFace6===true&&r.sameSubject===true&&r.hairEyesFrecklesWardrobe===true&&r.naturalSkin===true&&r.rightsConfirmed===true,'face 6 identity, quality or source rights not reviewed');
 check(r.poseSha256&&Object.keys(r.poseSha256).length===8&&source.mouthPoses.every(x=>r.poseSha256[x.id]===x.sha256),'independent mouth-pose review missing/stale');
 const mouth=source.mouthRegion180x320;
 check(Array.isArray(mouth)&&mouth.length===4&&mouth.every(v=>Number.isFinite(v)&&v>0)&&mouth[0]+mouth[2]<=180&&mouth[1]+mouth[3]<=320,'measure actual mouth region; no Mira 2 coordinates reused');
 return [...new Map(files.map(x=>[x.file,x])).values()];
}
export function candidateConfig(source){
 validateSourceDescriptor(source);
 return assertHeroineConfig({id:selection.portraitId,mode:'validated-master',assetRoot:HEROINE6_ROOT,manifest:'master/manifest.json',packs:{1:'master',2:'master',4:'master'},speech:{manifest:'master/manifest.json',audit:'master/qa.json',dialogue:'signed-uk',subtitles:'phrase.text'},voice:{model:'uk_UA-ukrainian_tts-medium',speaker:'lada',speakerId:0,runtime:'ort-wasm-simd-threaded'},mouthRegion:[...source.mouthRegion180x320],runtime:{width:1080,height:1920,fps:30,assetLayout:'validated-master',selfies:true}});
}
async function probeImage(path){const {stdout}=await exec('ffprobe',['-v','error','-show_streams','-of','json',path],{maxBuffer:1024*1024,timeout:30_000});const streams=JSON.parse(stdout).streams;check(streams.length===1&&streams[0].codec_type==='video'&&streams[0].width===1080&&streams[0].height===1920&&!(streams[0].side_data_list??[]).some(s=>s.rotation),'actual image must be portrait 1080x1920: '+path);await exec('ffmpeg',['-v','error','-xerror','-i',path,'-frames:v','1','-f','null','-'],{timeout:30_000,maxBuffer:1024*1024});}
export async function inspectSource(root,{inspect=probeImage}={}){
 const dir=join(root,'source');check(!(await lstat(dir)).isSymbolicLink(),'source dir is a symlink');
 const bytes=await regular(join(dir,'manifest.json'),64*1024),data=JSON.parse(bytes),files=validateSourceDescriptor(data);
 const allowed=new Set(['manifest.json',...files.map(x=>x.file)]);const entries=await readdir(dir,{withFileTypes:true});check(entries.every(x=>x.isFile()&&!x.isSymbolicLink()&&allowed.has(x.name))&&entries.length===allowed.size,'unlisted/missing source payload');
 for(const row of files){const path=join(dir,row.file),body=await regular(path,16*1024*1024);check(body.length===row.bytes&&sha(body)===row.sha256,'source image SHA/size mismatch: '+row.file);await inspect(path);}
 return {sourceManifestSha256:sha(bytes),source:data,config:candidateConfig(data)};
}
export async function intakeHeroine6(root=resolve(HEROINE6_ROOT),{sourceOnly=false}={}){
 const checks=[];const add=async(name,fn)=>{try{const detail=await fn();checks.push({name,pass:true,detail});return detail;}catch(e){checks.push({name,pass:false,error:e.message});return null;}};
 const source=await add('face #6 portrait and 8 source mouth poses',()=>inspectSource(root));
 let master=null;
 if(!sourceOnly){
  master=await add('PR147 signed 1080x1920 30fps master and independent AV/WebKit intake',async()=>{
   check(source,'source not approved');const path=join(root,'master','manifest.json');const m=JSON.parse(await regular(path,48*1024));check(m.portraitId==='heroine-6'&&m.fps===30,'must be exact heroine-6 with explicit native 30 fps master');
   const qa=JSON.parse(await regular(join(root,'master','qa.json'),2*1024*1024));
   check(qa.sourceManifestSha256===source.sourceManifestSha256,'master QA not bound to exact source images');
   check(qa.visual?.clips&&Object.values(qa.visual.clips).every(c=>c.naturalBlink===true&&c.naturalGaze===true&&c.noJerks===true&&c.noWaxyEffect===true&&c.identityConsistent===true),'visual review missing blink/gaze/jerk/skin checks');
   const result=await validateHeroine(path,{expected:source.config});check(result.pass,'PR147 intake FAIL: '+result.checks.filter(c=>!c.pass).map(c=>c.name+': '+c.error).join('; '));
   return {manifestSha256:result.manifestSha256,checks:result.checks.length};
  });
 }
 return {schema:1,scope:sourceOnly?'source-only':'candidate-intake',portraitId:selection.portraitId,activePortrait:ACTIVE_HEROINE.id,mira2Reserved:true,pass:checks.every(x=>x.pass),releaseApproved:false,checks,config:source?.config??null,master:master??null};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2),sourceOnly=args.includes('--source-only');const paths=args.filter(a=>a!=='--source-only');
 if(paths.length>1){console.error('usage: node scripts/validate-heroine-6.mjs [candidate-root] [--source-only]');process.exitCode=1;}
 else {const r=await intakeHeroine6(resolve(paths[0]??HEROINE6_ROOT),{sourceOnly});console.log(JSON.stringify(r,null,2));console.log(r.pass?(sourceOnly?'SOURCE PASS':'INTAKE PASS (not release)'):'FAIL');process.exitCode=r.pass?0:1;}
}
