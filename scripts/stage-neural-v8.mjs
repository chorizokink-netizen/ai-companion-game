import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {cp, mkdir, readFile, readdir, rename, rm, stat, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import sharp from 'sharp';

const run=promisify(execFile), hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const faceIds=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'];
const states=['listen','smile','empathy','think','hello','quiet-laugh','surprise','nod','no','side-glance','yawn','night-listen','night-smile'];
const bridges=['day-to-night','night-to-day'];
const originalSize=[1080,1920];
// The source QA lists quality metrics but no checksums for the twelve bridges.
const bridgeDigests={
  'marko-1':['cf7be7273ce13224dce8035529bbedca5f48713821b571175a02ab6bfc01943a','dc2d6a1d1de14f5b449d9f580506bc6f300bb999737e9b3ebb6c01f8cfeb2f70'],
  'marko-2':['fabb7e86ee9acdc9c422962966795b788814b8cac3e469dd688468bdafed7b17','767ed2be3fac717e262eae41c19313707194f6cd73d30bbc6612911b289ea456'],
  'marko-3':['27edbd4594d9a95e96b95b4d135fcce4af2cfb04d704f8c09b8e374a3ae9105b','4e13a0141c960defcc2ea5c9bcda9ef3f2cae6fb62939c6fb8940e46613b26e7'],
  'mira-1':['813ff4e599debf05f48bfb1ccb96bfeef4323ca8ec65f88e7ad2050a27b2c057','b1767c6666e53a4a8c1f9648740cc75fbeae8ae691cdad8e8147c0536f3b2fcf'],
  'mira-2':['d13250f3e156caf1ae7a650deab698605702220acab474bfac29b7c7760f3ed6','305581231f4c26cb18afb4fa49f9807dd2724f853239c8d489489f407515752a'],
  'mira-3':['b03099dba31f3d9c6f79d06b63c176e8f3e540447a3ccadabee54badd0019131','db1ad0b41e9650bca53b7d332dac0a4fdcea03099431fc1c5ac2892ce56c8a00'],
};
const readJson=async file=>JSON.parse(await readFile(file,'utf8'));
const wait=async (params, fn)=>{
 const queue=[...params];
 await Promise.all(Array.from({length:Math.min(queue.length,Math.min(8,Math.max(1,Number(process.env.NEURAL_BUILD_JOBS)||4)))},async()=>{
   while(queue.length)await fn(queue.shift());
 }));
};
const fileHash=async path=>hash(await readFile(path));
async function probe(path){
 const {stdout}=await run('ffprobe',['-v','error','-show_entries','stream=codec_name,codec_type,width,height,duration,r_frame_rate:format=duration','-of','json',path]);
 return JSON.parse(stdout);
}
function reject(message){throw Error('Neural V8: '+message);}

export async function stageNeuralV8(output,{reviewOnly=false,
 source=resolve('status/review/neural-v8-clips'),bases=resolve('status/review/neural-v8-bases'),
 speech=resolve('assets-src/neural-video/v8-speech'),
}={}){
 const [idx,qa,basis]=await Promise.all([readJson(join(source,'index.json')),readJson(join(source,'decoded-qa.json')),readJson(join(bases,'manifest.json'))]);
 if(idx.width!==1080||idx.height!==1920||idx.fps!==25||qa.summary?.state_clips!==78||
    qa.summary?.light_bridges!==12||Object.keys(idx.portraits??{}).length!==6)reject('wrong source set');
 const voices=await readJson(join(speech,'manifest.json')).catch(error=>{
   if(error.code!=='ENOENT')throw error;
   if(!reviewOnly)reject('release requires verified native 1080×1920 voiced input for all six faces; V8 state clips are silent');
   return null;
 });
 for(const id of faceIds){
   if(!idx.portraits[id]||!qa.portraits[id])reject('missing portrait '+id);
   if(!reviewOnly&&(!Array.isArray(voices?.portraits?.[id]?.phrases)||!voices.portraits[id].phrases.length||
      !voices.portraits[id].phrases.some(p=>p.id==='intro-day')||
      !voices.portraits[id].phrases.some(p=>p.id==='intro-night')))reject('missing independently voiced day/night material for '+id);
 }
 const basisRows=basis.portraits;
 const posterDir=join(output,'portraits-v8');
 await mkdir(posterDir,{recursive:true});
 await wait(faceIds,async id=>{
   const anchor=Array.isArray(basisRows)?basisRows.find(row=>[row.id,row.portraitId].includes(id)):basisRows?.[id];
   const image=join(bases,'portraits',id+'.png');
   const expected=anchor?.output_sha256??anchor?.sha256;
   const pixels=await sharp(image).metadata();
   if(pixels.width!==1080||pixels.height!==1920||!expected||await fileHash(image)!==expected)reject('unsigned candidate poster '+id);
   await sharp(image).resize(540,960,{fit:'inside',withoutEnlargement:true}).webp({quality:86}).toFile(join(posterDir,id+'.webp'));
 });
 const silentRows=await Promise.all(faceIds.flatMap(id=>[...states,...bridges].map(async name=>{
   const bridge=bridges.includes(name);
   const item=idx.portraits[id][bridge?'bridges':'states']?.[name];
   if(item!==`clips/${id}/${name}.mp4`)reject('invalid source path '+id+'/'+name);
   const path=join(source,item);
   const meta=await probe(path);
   const [track]=meta.streams;
   if(meta.streams.length!==1||track?.codec_name!=='h264'||track.width!==originalSize[0]||
      track.height!==originalSize[1]||track.r_frame_rate!=='25/1'||!Number.isFinite(Number(meta.format.duration)))reject('invalid silent source '+path);
   const expected=bridge?bridgeDigests[id][bridges.indexOf(name)]:qa.portraits[id].states?.[name]?.sha256;
   if(await fileHash(path)!==expected)reject('clip hash mismatch '+id+'/'+name);
   return {id,name,input:path,durationMs:Math.round(Number(meta.format.duration)*1000),voiced:false};
 })));
 const voicedRows=[];
 if(voices)for(const id of faceIds)for(const spec of voices.portraits?.[id]?.phrases??[]){
   if(!/^[a-z][a-z0-9-]{0,40}$/.test(spec.id??'')||!spec.text?.trim()||!Array.isArray(spec.tags)||
      spec.nativeSource!==true||JSON.stringify(spec.sourcePx)!=='[1080,1920]'||!/^https:\/\//.test(spec.provenance??'')||!spec.commercialMediaLicense)
     reject('missing voiced source provenance '+id+'/'+spec.id);
   const input=join(speech,id,'say-'+spec.id+'.mp4'), audio=join(speech,id,'say-'+spec.id+'.m4a');
   const [videoInfo,audioInfo,inHash,audioHash]=await Promise.all([probe(input),probe(audio),fileHash(input),fileHash(audio)]);
   const [track]=videoInfo.streams,[recording]=audioInfo.streams;
   const durationMs=Math.round(Number(videoInfo.format.duration)*1000);
   if(videoInfo.streams.length!==1||track?.codec_name!=='h264'||track.width!==1080||track.height!==1920||
      audioInfo.streams.length!==1||recording?.codec_name!=='aac'||inHash!==spec.sha256||audioHash!==spec.audioSha256||
      !Number.isFinite(durationMs)||Math.abs(durationMs-Math.round(Number(audioInfo.format.duration)*1000))>80)
      reject('invalid authored speech pair '+id+'/'+spec.id);
   voicedRows.push({id,name:spec.id,input,audio,durationMs,voiced:true,spec});
 }
 const result={};
 const rows=[...silentRows,...voicedRows];
 for(const width of [540,720]){
   const height=width*16/9, scratch=join(output,`.neural-v8-${width}`);
   await rm(scratch,{recursive:true,force:true});
   const all={};
   for(const id of faceIds){
     await mkdir(join(scratch,'neural-packs','v8',id),{recursive:true});
     all[id]={version:8,portraitId:id,actor:id.startsWith('mira')?'mira':'mark',width,height,assets:{},phrases:[]};
   }
   await wait(rows,async row=>{
     const {id,name,input,voiced,spec,audio,durationMs}=row;
     const directory=join(scratch,'neural-packs','v8',id);
     const file=(voiced?'say-':'state-')+name+'.mp4', out=join(directory,file);
     await run('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-threads','2','-i',input,
       '-map','0:v:0','-an','-vf',`scale=${width}:${height}:flags=lanczos,setsar=1,format=yuv420p`,
       '-c:v','libx264','-preset','veryfast','-crf',width===540?'25':'26','-threads','2','-g','50',
       '-pix_fmt','yuv420p','-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',
       '-movflags','+faststart',out],{maxBuffer:1000000});
     const data={file,durationMs,bytes:(await stat(out)).size,sha256:await fileHash(out)};
     if(voiced){
       const dest=out.replace(/\.mp4$/,'.m4a');
       await cp(audio,dest);
       all[id].phrases.push({...data,id:name,text:spec.text,tags:spec.tags,audio:{bytes:(await stat(dest)).size,sha256:await fileHash(dest)}});
     }else all[id].assets[name==='hello'?'greet':name]=data;
   });
   const portraits={};
   for(const id of faceIds){
     const pack=all[id];
     pack.assets.farewell=pack.assets.nod;
     pack.assets=Object.fromEntries(Object.entries(pack.assets).sort(([a],[b])=>a.localeCompare(b)));
     pack.phrases.sort((a,b)=>a.id.localeCompare(b.id));
     const manifest=Buffer.from(JSON.stringify(pack));
     const d=join(scratch,'neural-packs','v8',id);
     const files=await readdir(d);
     const bytes=(await Promise.all(files.map(async f=>(await stat(join(d,f))).size))).reduce((a,b)=>a+b,manifest.length);
     if(bytes>12000000)reject('portrait exceeds 12 MB '+id);
     if((await Promise.all(files.map(f=>stat(join(d,f))))).some(x=>x.size>2*1024*1024))
       reject('clip exceeds the handset validator cap '+id);
     await writeFile(join(d,'manifest.json'),manifest);
     portraits[id]={sha256:hash(manifest),bytes:manifest.length};
   }
   const release=hash(Buffer.from(JSON.stringify(portraits))).slice(0,16);
   const path=`media-v8-${width}-${release}`;
   await rm(join(output,path),{recursive:true,force:true});
   await rename(scratch,join(output,path));
   result[width]={path:path+'/',graded:true,portraits};
 }
 return result;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const dir=resolve(process.argv[2]??'dist/video-mode');
 console.log(JSON.stringify(await stageNeuralV8(dir,{reviewOnly:process.env.NEURAL_V8_STATE_REVIEW==='1'})));
}
