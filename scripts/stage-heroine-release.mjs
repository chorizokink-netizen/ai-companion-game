import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {lstat,mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {promisify} from 'node:util';
import {ACTIVE_HEROINE,heroineManifestPath,isHeroineId} from '../shared/heroine-config.mjs';
import {readNeuralManifest} from '../src/ai/neural-pack-v1.js';

const run=promisify(execFile), sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const states=['listen','think','smile','empathy','greet','farewell'];
const cap=2*1024*1024;
const media=(...args)=>run('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-threads','1','-filter_threads','1',...args],{maxBuffer:1_000_000});
const fileName=/^[a-z0-9][a-z0-9-]{0,55}\.mp4$/;
const check=(condition,message)=>{if(!condition)throw Error('Heroine release: '+message);};

// The current player expects six reaction slots and signed exact-text speech.
// Idle, speaking motion and transition master files are independently validated
// by intake, not passed off as replacement speech. Existing player keeps the
// outgoing decoded frame until the next clip is ready.
export function heroineRuntimeInventory(master,version){
  const phrases=version===4?master.phrases:master.phrases.slice(0,23);
  return {assets:Object.fromEntries(states.map(key=>[key,{...master.assets[key]}])),phrases:phrases.map(p=>({...p}))};
}
function configMatches(master,config){
  check(config.mode==='validated-master'&&isHeroineId(config.id)&&config.runtime.width===1080&&config.runtime.height===1920,'invalid candidate config');
  check(master.portraitId===config.id&&master.actor==='mira'&&master.width===1080&&master.height===1920,'candidate identity/resolution mismatch');
  const voice=master.voiceProfile??{};
  check(voice.model===config.voice.model&&String(voice.speaker).toLowerCase()===config.voice.speaker&&voice.sid===config.voice.speakerId,'candidate voice does not match configured fallback');
  check(config.speech.subtitles==='phrase.text'&&config.speech.dialogue==='signed-uk','unsupported dialogue/subtitle mapping');
}
async function writePack({master,source,dir,version,width,height,variant='standard',native=false}){
  const inventory=heroineRuntimeInventory(master,version);
  const packed={version,portraitId:master.portraitId,actor:master.actor,width,height,assets:inventory.assets,phrases:inventory.phrases,voiceProfile:master.voiceProfile};
  const items=[...Object.values(packed.assets),...packed.phrases];
  await mkdir(dir,{recursive:true});
  let cursor=0;
  const workers=Math.max(1,Math.min(4,Number(process.env.NEURAL_BUILD_JOBS??4)||4));
  await Promise.all(Array.from({length:workers},async()=>{
    while(cursor<items.length){
      const p=items[cursor++];
      check(fileName.test(p.file),'unsafe clip name '+p.file);
      const original=join(source,p.file),target=join(dir,p.file);
      const body=await readFile(original);check(body.length===p.bytes&&sha(body)===p.sha256,'source changed after validation '+p.file);
      // The master 1080 tier uses the existing encoded picture unchanged;
      // other tiers are deliberate handset/legacy downscales only. No
      // synthesis, grading, lip patch, or change of source AAC is performed.
      if(native)await media('-i',original,'-map','0:v:0','-an','-c:v','copy','-movflags','+faststart',target);
      else await media('-i',original,'-map','0:v:0','-an','-vf',`scale=${width}:${height}:flags=lanczos`,
        '-c:v','libx264','-preset','veryfast','-crf',width===360?'27':'25','-maxrate',width===360?'220k':'420k','-bufsize','700k',
        '-pix_fmt','yuv420p','-fps_mode','passthrough','-movflags','+faststart',target);
      const video=await readFile(target);check(video.length<=cap,'runtime clip exceeds cap '+p.file);
      p.bytes=video.length;p.sha256=sha(video);
      if(p.text){
        const sidecar=p.file.replace(/\.mp4$/,'.m4a');
        check(p.audio?.file===sidecar,'unexpected audio filename '+p.file);
        const data=await readFile(join(source,sidecar));
        check(data.length===p.audio.bytes&&sha(data)===p.audio.sha256,'source AAC changed '+sidecar);
        await writeFile(join(dir,sidecar),data);
        // Mobile and new native packs use explicit signed sidecar descriptors.
        p.audio={bytes:data.length,sha256:sha(data)};
        delete p.subtitle;
        if(version!==4)delete p.tier;
      }
    }
  }));
  const data=Buffer.from(JSON.stringify(packed)+'\n');
  check(data.length<=48*1024,'manifest exceeds runtime cap');
  const parsed=readNeuralManifest(packed,master.portraitId,'https://audit.invalid/',version,data.length,variant);
  const total=data.length+items.reduce((sum,p)=>sum+p.bytes+(p.audio?.bytes??0),0);
  const limit=variant==='standard'?(version===4?32_000_000:version===2?8_000_000:10*1024*1024):12_000_000;
  check(total<=limit,'runtime package exceeds cap '+variant+'/'+version+' '+total);
  check(parsed.phrases.length===inventory.phrases.length,'runtime phrase loss');
  await writeFile(join(dir,'manifest.json'),data);
  return {bytes:data.length,sha256:sha(data),total};
}

// Invoked only by the explicit future-release mode. The production build
// cannot use a partial/unreviewed candidate or stale reuse directory.
export async function stageValidatedHeroine(output){
  const config=ACTIVE_HEROINE,manifestPath=resolve(heroineManifestPath());
  check(config.runtime.assetLayout==='validated-master','candidate layout must be validated-master');
  check(!(await lstat(manifestPath)).isSymbolicLink(),'manifest is a symlink');
  const source=dirname(manifestPath),manifestBytes=await readFile(manifestPath),master=JSON.parse(manifestBytes);
  configMatches(master,config);
  const {validateHeroine}=await import('./validate-heroine.mjs');
  const verdict=await validateHeroine(manifestPath,{evidencePath:join(source,'qa.json'),expected:config});
  check(verdict.pass===true,'candidate intake failed; run npm run validate:heroine for details');
  check(sha(await readFile(manifestPath))===sha(manifestBytes),'manifest changed after intake');
  const id=config.id;
  for(const [version,width,height] of [[1,360,640],[2,720,1280],[4,1080,1920]]){
    await writePack({master,source,dir:join(output,'media-r5','neural-packs','v'+version,id),version,width,height,native:version===4});
  }
  const releases={};
  for(const width of [432,540,720]){
    const path='media-mobile-'+width+'-'+sha(Buffer.concat([manifestBytes,Buffer.from(String(width))])).slice(0,16)+'/';
    const proof=await writePack({master,source,dir:join(output,path,'neural-packs','v4',id),version:4,width,height:width*16/9,variant:'mobile-'+width});
    releases[width]={path,portraits:{[id]:{bytes:proof.bytes,sha256:proof.sha256}}};
  }
  const poster=join(output,'portraits',id+'.webp');
  await mkdir(dirname(poster),{recursive:true});
  await media('-i',join(output,releases[720].path,'neural-packs','v4',id,master.assets.listen.file),'-frames:v','1','-vf','scale=360:640','-c:v','libwebp','-quality','85',poster);
  return {speechV3:null,mobile432:releases[432],mobile540:releases[540],mobile720:releases[720],poster:'portraits/'+id+'.webp'};
}
