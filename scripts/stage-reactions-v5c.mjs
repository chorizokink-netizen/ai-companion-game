import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {mkdir,readFile,rename,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {reactionKeys} from '../preview/neural/reactions-v5c.mjs';

const run=promisify(execFile), hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const ids=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'];
const sourceFile='status/review/neural-v5c/video-mode-assets.json';
export const reactionPayloadCap=9_600_000;

export async function stageReactionsV5c(output){
  const source=JSON.parse(await readFile(sourceFile));
  if(source.version!=='v5c'||Object.keys(source.portraits).length!==ids.length)throw Error('Missing neural-v5c source');
  const staged=await mkdtemp(join(output,'.reactions-'));
  const portraits=Object.fromEntries(ids.map(id=>[id,{}]));
  const jobs=ids.flatMap(id=>reactionKeys.map(key=>[id,key]));
  try{
    await Promise.all(ids.map(id=>mkdir(join(staged,id))));
    async function encode(id,key){
      const row=source.portraits[id]?.[key],prefix='status/review/neural-';
      const tracks=[...Object.values(source.portraits[id]??{})];
      if(tracks.length!==reactionKeys.length||!row?.reviewSource||
        !new RegExp('^'+prefix+'v5(?:b|c)?/clips/'+id+'-[a-z-]+\\.mp4$').test(row.reviewSource)||
        row.reviewSource.split('/').at(-1)!==row.file||row.voiced!==false||row.runtimeLoop!==(key==='nightListen')||
        !Number.isInteger(row.durationMs)||row.durationMs<700||row.durationMs>12_000)throw Error('Invalid v5c source '+id+'/'+key);
      const original=await readFile(row.reviewSource);
      if(original.length!==row.bytes||hash(original)!==row.sha256)throw Error('Changed v5c source '+row.reviewSource);
      const dst=join(staged,id,row.file);
      const night=key.startsWith('night'), limit=night?305:255;
      // Preserve the approved full-scene night lighting. A single silent
      // 540p rendition uses the existing bounded decoder on both profiles.
      await run('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-threads','1','-i',row.reviewSource,
        '-map','0:v:0','-an','-filter_threads','1','-vf','scale=540:960:flags=lanczos:in_color_matrix=bt601:out_color_matrix=bt709,setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
        '-c:v','libx264','-preset','medium','-crf',night?'24':'25','-maxrate',limit+'k','-bufsize','90k',
        '-x264-params','keyint=125:min-keyint=25:scenecut=0','-pix_fmt','yuv420p','-threads','1',
        '-fps_mode','passthrough','-movflags','+faststart',dst]);
      const {stdout}=await run('ffprobe',['-v','error','-show_entries','stream=codec_name,codec_type,width,height,avg_frame_rate,duration,color_space','-of','json',dst]);
      const [video,...extra]=JSON.parse(stdout).streams;
      const bytes=await readFile(dst);
      if(extra.length||video?.codec_name!=='h264'||video.width!==540||video.height!==960||video.avg_frame_rate!=='25/1'||video.color_space!=='bt709'||
        Math.abs(Number(video.duration)*1000-row.durationMs)>1||bytes.length>385_000)throw Error('Invalid staged v5c '+id+'/'+key);
      portraits[id][key]={file:row.file,bytes:bytes.length,sha256:hash(bytes),durationMs:row.durationMs};
    }
    await Promise.all(Array.from({length:Math.min(6,Number(process.env.NEURAL_BUILD_JOBS)||4)},async()=>{while(jobs.length)await encode(...jobs.shift());}));
    const ordered=Object.fromEntries(ids.map(id=>[id,Object.fromEntries(reactionKeys.map(key=>[key,portraits[id][key]]))]));
    const manifest=JSON.stringify(ordered);
    const bytes=Object.values(ordered).flatMap(Object.values).reduce((sum,clip)=>sum+clip.bytes,Buffer.byteLength(manifest));
    if(bytes>reactionPayloadCap)throw Error('V5c exceeds budget: '+bytes);
    const path='media-reactions-v5c-'+hash(manifest).slice(0,16)+'/';
    await writeFile(join(staged,'manifest.json'),manifest);
    await rename(staged,join(output,path));
    console.log('Neural v5c:',JSON.stringify({path,bytes,clips:48}));
    return {path,portraits:ordered,bytes};
  }finally{await rm(staged,{recursive:true,force:true});}
}
