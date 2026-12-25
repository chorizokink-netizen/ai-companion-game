// Strict release evidence gate; only input is actual candidate test receipts.
// This does not run iOS or certify authored attestation, and never deploys.
import {createHash} from 'node:crypto';import {createReadStream} from 'node:fs';import {lstat,readFile} from 'node:fs/promises';import {join,resolve} from 'node:path';import {fileURLToPath} from 'node:url';
import {intakeHeroine6,HEROINE6_ROOT} from './validate-heroine-6.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),check=(x,msg)=>{if(!x)throw Error(msg);};
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s),commit=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s),number=n=>Number.isFinite(n),integer=n=>Number.isSafeInteger(n)&&n>=0;
export function verifyRuntimeReceipt(r,{manifestSha256,sourceManifestSha256,head}){
 check(r?.schema===1&&r.portraitId==='heroine-006'&&r.manifestSha256===manifestSha256&&r.sourceManifestSha256===sourceManifestSha256&&r.head===head&&commit(head),'runtime evidence not bound to exact candidate/commit');
 check(['native','web'].includes(r.kind)&&['iPhone SE','iPhone 13'].includes(r.profile),'incorrect endpoint');
 check(r.kind==='native'?(r.actualIOS===true&&typeof r.os==='string'&&(r.physicalDevice===true||r.actualIOSSimulator===true)):r.engine==='webkit','wrong test engine/device');
 check(r.scope==='production-game'&&r.handheld==='on'&&r.mira2Inactive===true&&r.errors===0&&r.crashes===0&&r.stalls===0,'not a complete production game run');
 check((r.profile==='iPhone 13'?r.width===1080:[270,360,540,720,1080].includes(r.width))&&r.height===r.width*16/9&&r.sourceFPS===30,'wrong media tier/encoded FPS');
 const targetSeconds=r.kind==='native'?1200:600,targetTurns=r.kind==='native'?100:45,minFPS=r.profile==='iPhone 13'?30:24;
 check(number(r.elapsedSeconds)&&r.elapsedSeconds>=targetSeconds&&integer(r.completedTurns)&&r.completedTurns>=targetTurns,'full conversation missing');
 check(r.maxSlots===1&&r.maxVideoSources===1&&r.maxNetworkClipPaths===1&&r.maxVideoBlobs===0&&r.finalSlots===0&&r.finalVideoSources===0&&r.finalNetworkClipPaths===0,'ownership/release invariant failed');
 check(r.uniqueFramesVerified===true&&integer(r.presentedFrames)&&r.presentedFrames+1>=Math.floor(r.elapsedSeconds*minFPS),'unique presented frame cadence below required target');
 check(Array.isArray(r.frameWindows)&&r.frameWindows.length>=Math.floor(r.elapsedSeconds/10)-1,'missing frame windows');
 let prev=0;for(const w of r.frameWindows){check(number(w.start)&&number(w.end)&&Math.abs(w.start-prev)<=.1&&w.end>w.start&&w.end-w.start>=9.8&&w.end-w.start<=10.5&&integer(w.uniqueFrames)&&w.uniqueFrames+1>=Math.floor((w.end-w.start)*minFPS),'unstable frame window');prev=w.end;}
 check(r.elapsedSeconds-prev<=10.5,'missing final frame window');
 // Actual same-session measured physical footprint or browser PSS, not JS heap.
 check(r.metric===(r.kind==='native'?'summed process physical footprint':'Linux browser descendant tree PSS (KiB × 1024)'),'wrong memory measurement');
 check(Array.isArray(r.preAnswerSamples)&&r.preAnswerSamples.length>=3&&Array.isArray(r.samples)&&r.samples.length>=Math.floor(targetSeconds/3),'missing pre-answer or full-call measurements');
 const validateRow=s=>check(number(s.t)&&integer(s.bytes)&&s.bytes>0&&s.completeAttribution===true,'invalid or incomplete process attribution sample');
 r.preAnswerSamples.forEach(validateRow);r.samples.forEach(validateRow);check(r.preAnswerSamples.every(s=>s.t<0)&&r.preAnswerSamples.at(-1).t>=-2,'invalid preanswer window');
 let t=-1;for(const s of r.samples){check(s.t>=0&&s.t>t&&(t<0?s.t<=2:s.t-t<=3),'memory sample gap');t=s.t;}check(r.elapsedSeconds-t<=3&&t<=r.elapsedSeconds+1,'memory samples do not cover call');
 const sorted=r.preAnswerSamples.map(s=>s.bytes).sort((a,b)=>a-b),mid=Math.floor(sorted.length/2),base=sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
 const peak=Math.max(...r.samples.map(s=>s.bytes))-base;const end=r.samples.at(-1).bytes-base;
 check(peak<=30_000_000&&end<=30_000_000,'peak/end exceeds 30 MB');
 // Per-lease actual native end/complete frame progress and independent output capture.
 check(Array.isArray(r.turns)&&r.turns.length===r.completedTurns,'missing classified completed voice turns');const leases=new Set();let lateRecorded=false;let recorded=0;
 for(const [i,row] of r.turns.entries()){
  check(row.turn===i+1&&row.completed===true&&['recorded','real-fallback'].includes(row.kind)&&row.outputCapture?.kind==='independent-output-pcm'&&digest(row.outputCapture.sha256)&&number(row.outputCapture.rms)&&row.outputCapture.rms>.001,'unproved or silent conversation turn');
  if(row.kind==='recorded'){check(integer(row.leaseId)&&row.leaseId>0&&!leases.has(row.leaseId)&&row.nativeEnded===true&&row.releasedAfterEnd===true&&row.exactClip===true&&integer(row.expectedFrames)&&row.expectedFrames>0&&integer(row.uniqueFrames)&&row.uniqueFrames+1>=row.expectedFrames&&row.outputCapture.leaseId===row.leaseId,'recorded lease completion/PCM not verified');leases.add(row.leaseId);recorded++;if(row.turn>r.completedTurns*.75)lateRecorded=true;}
 }
 check(recorded>0&&lateRecorded&&r.muteControl?.kind==='independent-output-pcm'&&digest(r.muteControl.sha256)&&number(r.muteControl.rms)&&r.muteControl.rms>=0&&r.muteControl.rms<=.001,'missing recorded late turn or mute control');
 check(r.visualReview?.identityConsistent===true&&r.visualReview?.lipSync===true&&r.visualReview?.naturalBlink===true&&r.visualReview?.naturalGaze===true&&r.visualReview?.noJerks===true&&r.visualReview?.noWaxyEffect===true&&typeof r.visualReview.reviewer==='string'&&r.visualReview.reviewer.trim()&&Number.isFinite(Date.parse(r.visualReview.reviewedAt)),'runtime AV review incomplete');
 check(digest(r.artifactSha256)&&integer(r.ciRunId)&&r.ciRunId>0,'missing raw CI artifact identity');
 return {profile:r.profile,kind:r.kind,physicalDevice:r.physicalDevice===true,elapsedSeconds:r.elapsedSeconds,fps:r.presentedFrames/r.elapsedSeconds,peakDeltaBytes:peak,endDeltaBytes:end,recordedTurns:recorded,fallbackTurns:r.completedTurns-recorded};
}
async function read(path){const st=await lstat(path);check(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&st.size<=40*1024*1024,'unsafe/missing receipt');return readFile(path);}
async function artifactDigest(path){const st=await lstat(path);check(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&st.size<=1024*1024*1024,'unsafe/missing original CI artifact');const hash=createHash('sha256');for await(const chunk of createReadStream(path))hash.update(chunk);return hash.digest('hex');}
export async function releaseGate(root,evidenceDir,head){
 const intake=await intakeHeroine6(root);const result={schema:1,scope:'release-evidence-contract',pass:false,intake,checks:[]};if(!intake.pass)return result;
 const sourceManifestSha256=intake.checks[0].detail.sourceManifestSha256,manifestSha256=intake.master.manifestSha256;
 for(const [profile,slug] of [['iPhone SE','se'],['iPhone 13','iphone13']])for(const kind of ['native','web']){
  const name=kind+'-'+slug;try{const receipt=JSON.parse(await read(join(evidenceDir,name+'.json')));const detail=verifyRuntimeReceipt(receipt,{manifestSha256,sourceManifestSha256,head});check(receipt.profile===profile&&receipt.kind===kind,'duplicate/wrong endpoint receipt');check(await artifactDigest(join(evidenceDir,name+'-artifact.zip'))===receipt.artifactSha256,'original CI artifact digest mismatch');
   for(const stage of ['active','ended']){const image=await read(join(evidenceDir,name+'-'+stage+'.png'));check(image.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))&&sha(image)===receipt.screenshots?.[stage],'missing/stale screenshot '+stage);}
   result.checks.push({name,pass:true,detail});}catch(e){result.checks.push({name,pass:false,error:e.message});}
 }
 result.pass=result.checks.length===4&&result.checks.every(r=>r.pass);return result;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [head,evidence,root=HEROINE6_ROOT,...extra]=process.argv.slice(2);
 try{check(commit(head)&&evidence&&!extra.length,'usage: node scripts/validate-heroine-6-release.mjs <tested-commit> <evidence-directory> [candidate-root]');const r=await releaseGate(resolve(root),resolve(evidence),head);console.log(JSON.stringify(r,null,2));console.log(r.pass?'PASS':'FAIL');process.exitCode=r.pass?0:1;}catch(e){console.error(e.message);console.log('FAIL');process.exitCode=1;}
}
