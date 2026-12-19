import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {copyFile,lstat,mkdir,mkdtemp,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {readNeuralManifest} from '../src/ai/neural-pack-v1.js';

const execute=promisify(execFile);
const digest=body=>createHash('sha256').update(body).digest('hex');
const rows=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'];
const maxPackage=12_000_000;
const maxFile=2*1024*1024;
const file=/^[a-z0-9][a-z0-9-]{0,55}\.mp4$/;
const media=(...args)=>execute('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-threads','1','-filter_threads','1',...args],{maxBuffer:1_000_000});

// Mobile uses the same verified speech and R5 reactions, downscaled once at
// build time. Desktop files never change. Keeping one mobile copy of each
// speech pair avoids fetching both the legacy and the verified video.
export async function stageMobile540(output,verified){
  if(!verified)return null;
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
        await media('-i',source,'-map','0:v:0','-an','-vf','scale=540:960:flags=lanczos',
          '-c:v','libx264','-preset','veryfast','-crf','25','-maxrate','450k','-bufsize','700k',
          '-pix_fmt','yuv420p','-threads','1','-fps_mode','passthrough','-movflags','+faststart',destination);
        const mobile=await readFile(destination);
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
        if(total>maxPackage)throw Error('Mobile portrait exceeds 12 MB '+id+' '+total);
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
