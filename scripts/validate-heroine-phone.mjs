// Owner-authorized #6 phone-first intake: no 1080p master requirement.
// A review-only set is not automatically an active dialogue package.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
const sha=b=>createHash('sha256').update(b).digest('hex');
const read=async p=>{const b=await readFile(p);return JSON.parse((p.endsWith('.gz')?gunzipSync(b):b).toString());};
const check=(condition,msg)=>{if(!condition)throw Error(msg);};
const ids=['listen-review','speak-review','smile-laugh-review','empathy-review','surprise-review','think-glance-review','farewell-wave','quiet-laugh','touched'];
const id=p=>p.split('/').at(-1).replace(/\.mp4$/,'');
export function checkPhoneReceipt(r,{profile,tier,control,rows}){
  check(r.profile===profile&&r.tier===String(tier)&&r.control===control&&r.physicalDevice===false&&r.mode==='after'&&/^Chromium /.test(r.engine),'Wrong measured profile');
  const expected=control==='audio'?['speak-review']:[...ids,...ids];
  check(r.receipts.length===expected.length&&r.receipts.map(x=>x.id).sort().join()===expected.sort().join(),'Incomplete clips');
  check(r.receipts.every(x=>x.started&&x.width===tier&&x.height===tier*16/9&&x.callbacks>=2&&x.quality?.corruptedVideoFrames===0),'Missing decode receipt');
  check(r.samples.length>3&&r.samples.every(x=>x.valid)&&!r.sampleError&&!r.faults.length,'Incomplete PSS');
  const growth=Math.max(...r.samples.map(x=>x.bytes))-r.baselineBytes;
  check(growth===r.peakGrowthBytes,'Inconsistent actual PSS');
  check(r.metrics.maxAttached===1&&r.metrics.videoCount===1&&r.metrics.canvasCount===0&&r.metrics.cachedExpressions===0&&r.metrics.preloads.every(x=>x==='none')&&r.cleanup.images===0&&r.cleanup.liveUrls===0&&r.cleanup.urlCreated===r.cleanup.urlRevoked,'Media not released');
  if(control==='audio'||control==='mixed')check(r.metrics.decodedBytes===0&&r.metrics.elementPlayed&&r.metrics.elementNaturalEnds===(control==='audio'?1:2),'AAC did not finish via media element');
  if(rows)check(rows.every(x=>r.requests.some(q=>q.path==='/'+x.path)||control==='audio'&&id(x.path)!=='speak-review'),'Wrong media inputs');
  return {growthBytes:growth,memoryPass:profile!=='iPhone SE'||growth<=30_000_000,fpsPass:profile!=='iPhone 13'||(r.medianFPS>=30&&r.medianDistinctFPS>=30)};
}
export async function validatePhoneIntake({source,tier360,evidence}){
 const checks=[];const add=async(name,fn)=>{try{const result=await fn();checks.push({name,pass:result?.pass!==false,detail:result});}catch(e){checks.push({name,pass:false,error:e.message});}};
 let original,small;
 await add('540p and 360p verified phone source',async()=>{
   original=(await read(source)).phoneMedia.clips;small=(await read(tier360)).clips;
   for(const [tier,rows] of [[540,original],[360,small]]){
     check(rows.length===9&&rows.map(x=>id(x.path)).sort().join()===ids.slice().sort().join(),'Wrong nine-clip inventory');
     for(const row of rows){
       const b=await readFile(row.path);
       check(b.length===row.bytes&&sha(b)===row.sha256,'Checksum mismatch '+row.path);
       const streams=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',row.path])).streams;
       const frames=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v','-show_entries','frame=best_effort_timestamp_time','-of','json',row.path])).frames;
       check(frames.length===151&&frames.every((f,i)=>Math.abs(+f.best_effort_timestamp_time-i/30)<2e-6),'Invalid decoded 30fps timeline');
       check(streams.length===1&&streams[0].codec_name==='h264'&&streams[0].width===tier&&streams[0].height===tier*16/9&&streams[0].avg_frame_rate==='30/1'&&streams[0].r_frame_rate==='30/1'&&Number(streams[0].nb_frames)===151,'Bad phone media');
       if(tier===360)check(row.sourceSha256===original.find(x=>id(x.path)===id(row.path))?.sha256,'Wrong derivative source');
     }
   }
   check(original.reduce((n,x)=>n+x.bytes,0)<=6_000_000,'Phone media over budget');
   const historical=await read('status/review/inal-clips-light/phone-media.json');
   const voice=historical.phoneMedia.voice;const a=await readFile(voice.path);
   check(a.length===voice.bytes&&sha(a)===voice.sha256,'Unmatched signed AAC');
   const au=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',voice.path])).streams;
   check(au.length===1&&au[0].codec_name==='aac','Invalid AAC sidecar');
   return {count:18,source1080pRequired:false,signedAACBytes:a.length};
 });
 for(const [key,profile,tier,control] of [['seMuted','iPhone SE',360,'all'],['seAAC','iPhone SE',360,'audio'],['seMixed','iPhone SE',360,'mixed'],['iphone13','iPhone 13',540,'all']]){
   await add(key,async()=>{const r=checkPhoneReceipt(await read(evidence[key]),{profile,tier,control,rows:tier===360?small:original});return {...r,pass:r.memoryPass&&r.fpsPass};});
 }
 return {profile:'heroine-006-phone-first',source1080pRequired:false,pass:checks.every(x=>x.pass),checks};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [config]=process.argv.slice(2);
  try{const r=await validatePhoneIntake(await read(config));console.log(JSON.stringify(r,null,2));process.exitCode=r.pass?0:1;}catch(e){console.error(e.message);process.exitCode=1;}
}
