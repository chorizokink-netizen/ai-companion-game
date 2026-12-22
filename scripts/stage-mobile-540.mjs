import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {copyFile,lstat,mkdir,mkdtemp,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {readNeuralManifest} from '../src/ai/neural-pack-v1.js';

const execute=promisify(execFile);
const digest=body=>createHash('sha256').update(body).digest('hex');
import {ENABLED_NEURAL_PORTRAIT_IDS as rows} from '../shared/companion-roster.mjs';
import {authoredPortraitIds} from './companion-build-assets.mjs';
const maxPackage=12_000_000;
const maxFile=2*1024*1024;
// Exact #125 production manifest + 59 video files + 53 original AAC
// sidecars per portrait. Keep the ceiling on the complete payload, not
// only its video assets; an FFmpeg change may affect generated sizes.
const faceBudget={
  'mira-1':6_551_818,'mira-2':6_152_987,'mira-3':5_059_864,
  'marko-1':6_819_434,'marko-2':8_038_407,'marko-3':6_531_479,
};
const faceDetailRoot='assets-src/neural-video/mobile-face-detail-v2';
const scale='scale=540:960:flags=lanczos';
const file=/^[a-z0-9][a-z0-9-]{0,55}\.mp4$/;
const media=(...args)=>execute('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-threads','1','-filter_threads','1',...args],{maxBuffer:1_000_000});

// Mobile uses the same verified speech and R5 reactions, downscaled once at
// build time. Desktop files never change. Keeping one mobile copy of each
// speech pair avoids fetching both the legacy and the verified video.
export async function stageMobile540(output,verified){
  if(!verified)return null;
  const review=JSON.parse(await readFile(join(faceDetailRoot,'proof.json'),'utf8'));
  if(review.schema!==1||JSON.stringify(Object.keys(review.portraits).sort())!==JSON.stringify([...authoredPortraitIds].sort()))
    throw Error('Invalid 540p face detail proof');
  const temporary=await mkdtemp(join(output,'.mobile-540-'));
  const portraits={},totals={},jobs=[];
  try{
    for(const id of rows){
      const base=join(output,'media-r5','neural-packs','v4',id);
      const v3=join(output,verified.path,id);
      const out=join(temporary,'neural-packs','v4',id);
      await mkdir(out,{recursive:true});
      const old=JSON.parse(await readFile(join(base,'manifest.json'),'utf8'));
      const proof=await readFile(join(v3,'speech.json'));
      if(verified.portraits[id]?.sha256!==digest(proof))throw Error('Missing verified mobile source for '+id);
      const utterances=new Map(JSON.parse(proof).rows.map(row=>[row[0],row]));
      const manifest={...old,width:540,height:960};
      const items=[...Object.values(manifest.assets),...manifest.phrases];
      if(Object.keys(review.portraits[id]).some(file=>!items.some(item=>item.file===file)))
        throw Error('Unknown reviewed 540p face detail '+id);
      const audioSizes=[];
      for(const item of items)jobs.push(async()=>{
        if(!file.test(item.file))throw Error('Bad mobile clip name');
        const verifiedRow=item.text?utterances.get(item.id):null;
        if(item.text&&verifiedRow?.[1]!==item.file)throw Error('Unpaired mobile speech '+id+'/'+item.id);
        const source=join(verifiedRow?v3:base,item.file);
        const original=await readFile(source);
        if(original.length!==(verifiedRow?.[2]??item.bytes)||digest(original)!==(verifiedRow?.[3]??item.sha256))
          throw Error('Invalid mobile source '+id+'/'+item.id);
        const destination=join(out,item.file);
        const encode=(filter,preset,crf,path)=>media('-i',source,'-map','0:v:0','-an','-vf',filter,
          '-c:v','libx264','-preset',preset,'-crf',crf,'-maxrate','450k','-bufsize','700k',
          '-pix_fmt','yuv420p','-threads','1','-fps_mode','passthrough','-movflags','+faststart',path);
        await encode(scale,'veryfast','25',destination);
        let mobile=await readFile(destination);
        const tuned=review.portraits[id]?.[item.file];
        if(tuned){
          // Ship only the frame-matched, reviewed 540p bytes, independent
          // of the CI runner's x264 version. Leave all other clips normal.
          const authored=verifiedRow?source:manifest.assets.listen===item
            ? item.source==='leonid-v4'?join('status','review','neural-v4','clips',id+'-listen.mp4')
              :join('assets-src','neural-video','neural-packs','v4',id,item.file)
            : null;
          if(!authored||
            digest(verifiedRow?original:await readFile(authored))!==tuned.sourceSha256)
            throw Error('540p face detail source changed '+id+'/'+item.file);
          const data=await readFile(join(faceDetailRoot,id,item.file));
          if(data.length!==tuned.bytes||digest(data)!==tuned.sha256||data.length>mobile.length)
            throw Error('Unverified or larger 540p face detail '+id+'/'+item.file);
          await writeFile(destination,data);mobile=data;
        }
        if(mobile.length>=maxFile)throw Error('Mobile clip over cap '+id+'/'+item.id);
        item.bytes=mobile.length;item.sha256=digest(mobile);
        if(verifiedRow){
          const sidecar=item.file.replace(/\.mp4$/,'.m4a');
          const sound=await readFile(join(v3,sidecar));
          if(sound.length!==verifiedRow[4]||digest(sound)!==verifiedRow[5])throw Error('Unpaired mobile audio '+id+'/'+item.id);
          // Keep the verified audio byte-identical.
          await copyFile(join(v3,sidecar),join(out,sidecar));
          audioSizes.push(sound.length);
        }
      });
      totals[id]={finish:async()=>{
        const body=JSON.stringify(manifest)+'\n';
        readNeuralManifest(manifest,id,'https://audit.invalid/',4,Buffer.byteLength(body),'mobile-540');
        const total=Buffer.byteLength(body)+items.reduce((sum,z)=>sum+z.bytes,0)+audioSizes.reduce((sum,z)=>sum+z,0);
        if(total>Math.min(maxPackage,faceBudget[id]))throw Error('Mobile portrait exceeds #125 size '+id+' '+total);
        await writeFile(join(out,'manifest.json'),body);
        portraits[id]={sha256:digest(body),bytes:Buffer.byteLength(body)};
        return total;
      }};
    }
    const workers=Math.max(1,Math.min(8,Number(process.env.NEURAL_BUILD_JOBS??4)||4));
    let offset=0;
    const pending=await Promise.allSettled(Array.from({length:workers},async()=>{
      while(offset<jobs.length)await jobs[offset++]();
    }));
    const failed=pending.find(result=>result.status==='rejected');if(failed)throw failed.reason;
    for(const id of rows)totals[id]=await totals[id].finish();
    const path='media-mobile-540-'+digest(JSON.stringify(portraits)).slice(0,16)+'/';
    const target=join(output,path);
    if(await lstat(target).catch(()=>null))throw Error('Mobile release output already exists: '+path);
    await rename(temporary,target);
    console.log('Mobile 540×960:',JSON.stringify({path,totals}));
    return {path,portraits};
  }finally{await rm(temporary,{recursive:true,force:true});}
}
