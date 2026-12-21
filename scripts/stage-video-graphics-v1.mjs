import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {copyFile,lstat,mkdir,mkdtemp,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {readNeuralManifest} from '../src/ai/neural-pack-v1.js';

const run=promisify(execFile);
const digest=data=>createHash('sha256').update(data).digest('hex');
const maxFile=2*1024*1024, filenames=/^[a-z0-9][a-z0-9-]{0,55}\.mp4$/;
// Exact deployed #127: mobile manifest + all video and original AAC bytes.
// The new 720 tier is judged against the old smaller phone payload too.
export const graphicsBaselineBytes=Object.freeze({
  'mira-1':6_544_577,'mira-2':6_121_010,'mira-3':5_021_262,
  'marko-1':6_812_140,'marko-2':8_019_857,'marko-3':6_507_886,
});
const ids=Object.keys(graphicsBaselineBytes);
export const graphicsBudget=id=>Math.floor(graphicsBaselineBytes[id]*6/5);
export function graphicsPortraitRate(id,items,audioTotal){
  const seconds=items.reduce((sum,item)=>sum+item.durationMs,0)/1000;
  // Allocate payload by clip time and leave headroom for the per-clip VBV
  // allowance, MP4 overhead and the signed manifest.
  const rate=Math.floor((graphicsBudget(id)-audioTotal-180_000)*8/(seconds+items.length*.2)/1000*.985);
  if(!Number.isFinite(rate)||rate<100)throw Error('Insufficient graded video budget: '+id);
  return rate;
}
export function graphicsClipRate(rate,clip,width){
  // The six silent states are short but listening loops can stay on screen
  // for minutes. Spend some remaining headroom on their eyes, hair and room
  // detail; the complete portrait must still pass the same byte ceiling.
  return clip.text?rate:Math.floor(rate*(width===720?1.8:1.45));
}
const sha=/^[a-f0-9]{64}$/;
export function readGraphicsProfile(w){
  if(w===540)return {width:540,height:960,crf:25.5};
  if(w===720)return {width:720,height:1280,crf:27};
  throw Error('Unsupported graded film profile');
}
function roundWindow(x,a,b,soft){
  const n=Math.max(0,Math.min(1,(x-a)/soft,(b-x)/soft));
  return n*n*(3-2*n);
}
export function graphicsHairRegion(id,width,height){
  // Three feathered windows around the authored framing, not a cut-out of
  // the head. Central eyes, mouth and clothes are outside the edge matte.
  const female=id.startsWith('mira-');
  const data=Buffer.alloc(width*height);
  const xSamples=Array.from({length:width},(_,x)=>{
    x=x/width;
    return [roundWindow(x,.20,.83,.08),Math.max(roundWindow(x,.17,.385,.065),roundWindow(x,.615,.855,.065))];
  });
  for(let y=0;y<height;y++){
    const row=y/height;
    const top=roundWindow(row,female?.044:.075,female?.217:.222,.068);
    const sides=roundWindow(row,.13,female?.542:.335,.075);
    for(let x=0;x<width;x++)data[y*width+x]=Math.round(255*Math.max(top*xSamples[x][0],sides*xSamples[x][1]));
  }
  return Buffer.concat([Buffer.from('P5\n'+width+' '+height+'\n255\n'),data]);
}
export function graphicsRoomRegion(width,height){
  // Start outside the silhouette of all six approved source positions.
  // Feather vertically above the shoulders and horizontally before hair.
  const smooth=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
  const data=Buffer.alloc(width*height);
  const xWeight=Array.from({length:width},(_,x)=>smooth((Math.abs(x/width-.5)-.267)/.17));
  for(let y=0;y<height;y++){
    const feather=smooth((.44-y/height)/.17);
    for(let x=0;x<width;x++)data[y*width+x]=Math.round(221*feather*xWeight[x]);
  }
  return Buffer.concat([Buffer.from('P5\n'+width+' '+height+'\n255\n'),data]);
}
export function graphicsFilter(id,{width,height},focus=false){
  const knee=id==='mira-1'?24:19;
  // Range is limited BT.709. Roll off highlights gradually while lightly
  // lifting the shadow toe; chroma is untouched. Only a bright local ridge
  // in the feathered hair area can blend toward its softly blurred luma.
  // Keep the eye, mouth and hair detail sharp within the same byte budget
  // by giving the face bounded encoder priority, not an image sharpening pass.
  const luma=`clip(val+3*sin(PI*clip((val-16)/219,0,1))-${knee}*pow(max(0,(val-106)/129),1.85),16,235)`;
  return [
    `[0:v]scale=${width}:${height}:flags=lanczos,lutyuv=y='${luma}',split=3[v][sm][base]`,
    '[sm]gblur=sigma=0.90:planes=1[soft]',
    '[base]extractplanes=y,split=2[a][b]',
    '[b]gblur=sigma=2.2[d]',
    "[a][d]lut2=c0='if(between(y,24,148),clip((x-y-6)*11,0,120),0)'[ridge]",
    '[1:v]format=gray[region]',
    "[ridge][region]lut2=c0='x*y/255'[mask]",
    ...(focus?[
      '[v][soft][mask]maskedmerge=planes=1,split=2[focused][room]',
      '[room]gblur=sigma='+(width===720?'3.2':'2.4')+'[ambient]',
      '[2:v]format=gray[roomMask]',
      '[focused][ambient][roomMask]maskedmerge=planes=1[finish]',
    ]:['[v][soft][mask]maskedmerge=planes=1[finish]']),
    '[finish]addroi=x=iw*0.25:y=ih*0.08:w=iw*0.51:h=ih*0.46:qoffset=-1/8,setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709[out]',
  ].join(';');
}
export async function encodeGraphicsClip({source,destination,mask,roomMask,id,profile,rate=240,crf=profile.crf}){
  await run('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-threads','1','-i',source,'-i',mask,...(roomMask?['-i',roomMask]:[]),
    '-filter_complex_threads','1','-filter_complex',graphicsFilter(id,profile,Boolean(roomMask)),'-map','[out]','-an',
    '-c:v','libx264','-preset','fast','-crf',String(crf),'-maxrate',rate+'k','-bufsize',Math.floor(rate*.4)+'k',
    '-x264-params','aq-mode=3:vbv-init=0.5:keyint=120:min-keyint=24:colorprim=bt709:transfer=bt709:colormatrix=bt709',
    '-pix_fmt','yuv420p','-threads','1','-fps_mode','passthrough',
    '-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',
    '-movflags','+faststart',destination],{maxBuffer:1_000_000});
}
async function packetTimeline(file){
  const {stdout}=await run('ffprobe',['-v','error','-select_streams','v:0','-show_packets',
    '-show_entries','packet=pts_time,duration_time','-of','csv=p=0',file],{maxBuffer:1_000_000});
  const all=stdout.trim().split('\n').map(line=>line.split(',').slice(0,2).map(Number)).sort((a,b)=>a[0]-b[0]);
  if(!all.length||all.some(([a,b])=>!Number.isFinite(a)||!Number.isFinite(b)))throw Error('Missing frame times: '+file);
  return all.map(([start,duration])=>[Math.round((start-all[0][0])*1e6),Math.round(duration*1e6)]);
}
export async function checkGraphicsTimeline(source,target){
  const [before,after]=await Promise.all([packetTimeline(source),packetTimeline(target)]);
  if(before.length!==after.length||before.some(([a,b],i)=>Math.abs(a-after[i][0])>100||Math.abs(b-after[i][1])>100))
    throw Error('Graphics encode changed frame timing: '+target);
  return before.length;
}
async function pool(items, fn){
  let offset=0;
  let error;
  const workers=Math.max(1,Math.min(8,Number(process.env.NEURAL_BUILD_JOBS??4)||4));
  await Promise.all(Array.from({length:workers},async()=>{
    while(offset<items.length&&!error){
      try{await fn(items[offset++]);}catch(e){error??=e;}
    }
  }));
  if(error)throw error;
}
async function readVerified(file,bytes,hash){
  const body=await readFile(file);
  if(body.length!==bytes||!sha.test(hash??'')||digest(body)!==hash)
    throw Error('Missing exact pre-graphics source: '+file);
  return body;
}

const changedClipCapsPath=new URL('../assets-src/neural-video/graphics-lipsync-caps.json',import.meta.url);
async function readChangedClipCaps(){
  try{return JSON.parse(await readFile(changedClipCapsPath,'utf8')).targets;}
  catch(error){if(error.code==='ENOENT')return {};throw error;}
}
export function changedGraphicsClipCap(targets,sourceHash,id,clip,width){
  const target=targets[sourceHash];if(!target)return null;
  const cap=target[width];
  if(target.clip!==id+'/'+clip||!Number.isSafeInteger(cap)||cap<1024||cap>=maxFile)throw Error('Invalid verified graphics cap: '+id+'/'+clip);
  return cap-64; // leave room for changed manifest decimal widths
}

export async function stageGraphics(output,verified,width){
  if(!verified)return null;
  const profile=readGraphicsProfile(width);
  const variant='mobile-'+width;
  const changedCaps=await readChangedClipCaps();
  const tmp=await mkdtemp(join(output,'.graphics-'+width+'-'));
  const masks=await mkdtemp(join(tmpdir(),'tykho-hair-'));
  const portraits={},totals={},jobs=[],inventory={};
  try{
    const roomMask=join(masks,'room.pgm');
    await writeFile(roomMask,graphicsRoomRegion(profile.width,profile.height));
    for(const id of ids){
      const base=join(output,'media-r5','neural-packs','v4',id),v3=join(output,verified.path,id);
      const out=join(tmp,'neural-packs','v4',id);
      await mkdir(out,{recursive:true});
      const mask=join(masks,id+'.pgm');
      await writeFile(mask,graphicsHairRegion(id,profile.width,profile.height));
      const old=JSON.parse(await readFile(join(base,'manifest.json'),'utf8'));
      const proof=await readVerified(join(v3,'speech.json'),verified.portraits[id]?.bytes,verified.portraits[id]?.sha256);
      const utterances=new Map(JSON.parse(proof).rows.map(row=>[row[0],row]));
      const manifest={...old,width:profile.width,height:profile.height};
      const items=[...Object.values(manifest.assets),...manifest.phrases];
      const audioTotal=[...utterances.values()].reduce((sum,row)=>sum+row[4],0);
      const rate=graphicsPortraitRate(id,items,audioTotal);
      const tasks=items.map(item=>{
        if(!filenames.test(item.file))throw Error('Bad graphics clip: '+id);
        const row=item.text?utterances.get(item.id):null;
        if(item.text&&row?.[1]!==item.file)throw Error('Unpaired graphics speech '+id+'/'+item.id);
        const source=join(row?v3:base,item.file),destination=join(out,item.file);
        const cap=row?changedGraphicsClipCap(changedCaps,row[3],id,item.id,width):null;
        return {id,item,row,source,destination,mask,roomMask,out,rate,cap};
      });
      jobs.push(...tasks);
      inventory[id]={manifest,items,tasks,out};
    }
    const encode=async(task,crf,initial)=>{
      const {id,item,row,source,destination,mask,roomMask,out,rate,cap}=task;
      if(initial){
        await readVerified(source,row?.[2]??item.bytes,row?.[3]??item.sha256);
        if(row){
          const sidecar=item.file.replace(/\.mp4$/,'.m4a');
          await readVerified(join(output,verified.path,id,sidecar),row[4],row[5]);
          await copyFile(join(output,verified.path,id,sidecar),join(out,sidecar));
          item.audio={bytes:row[4],sha256:row[5]};
        }
      }
      const rateCap=graphicsClipRate(rate,item,profile.width);
      let media;
      // The face ROI and VBV can pin the bitrate even if CRF is raised.
      // For the 16 known changes, try a tighter VBV before larger CRF steps.
      const attempts=cap?[[0,1],[.5,.98],[.75,.95],[1,.92],[1.5,.88],[2,.84],[3,.78],[4,.72]]:[[0,1]];
      for(const [extra,ratio] of attempts){
        await encodeGraphicsClip({source,destination,mask,roomMask,id,profile,rate:Math.floor(rateCap*ratio),crf:crf+extra});
        media=await readFile(destination);
        if(!cap||media.length<=cap)break;
      }
      if(media.length>=maxFile||cap&&media.length>cap)throw Error('Graphics clip over cap '+id+'/'+item.id+' '+width+'p: '+media.length+' > '+(cap??maxFile));
      item.bytes=media.length;item.sha256=digest(media);
    };
    await pool(jobs,task=>encode(task,profile.crf,true));
    const packBytes=id=>{
      const {manifest,items}=inventory[id];
      return Buffer.byteLength(JSON.stringify(manifest)+'\n')+items.reduce((sum,z)=>sum+z.bytes+(z.audio?.bytes??0),0);
    };
    // Retry an over-budget portrait at a measured quality step, never a
    // resolution change or an audio/lip-sync edit.
    for(const step of [1.5,3,4.5]){
      const retry=ids.filter(id=>packBytes(id)>graphicsBudget(id)).flatMap(id=>inventory[id].tasks);
      if(!retry.length)break;
      await pool(retry,task=>encode(task,profile.crf+step,false));
    }
    for(const id of ids){
      const {manifest,out}=inventory[id];
      const body=JSON.stringify(manifest)+'\n';
      readNeuralManifest(manifest,id,'https://audit.invalid/',4,Buffer.byteLength(body),variant);
      const total=packBytes(id);
      if(total>graphicsBudget(id))throw Error('Graphics portrait exceeds +20% '+id+' '+total);
      totals[id]=total;
      await writeFile(join(out,'manifest.json'),body);
      portraits[id]={sha256:digest(body),bytes:Buffer.byteLength(body)};
    }
    await pool(jobs,task=>checkGraphicsTimeline(task.source,task.destination));
    const path='media-mobile-'+width+'-'+digest(JSON.stringify(portraits)).slice(0,16)+'/';
    const target=join(output,path);
    if(await lstat(target).catch(()=>null))throw Error('Graphics output already exists: '+path);
    await rename(tmp,target);
    console.log('Graphics '+width+'×'+profile.height+':',JSON.stringify({path,totals}));
    return {path,portraits,graded:true};
  }finally{await rm(masks,{recursive:true,force:true});await rm(tmp,{recursive:true,force:true});}
}
