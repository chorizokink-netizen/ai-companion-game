import {ACTIVE_HEROINE,heroinePackSource,heroineManifestPath,heroineSpeechRoot} from '../shared/heroine-config.mjs';
import {build} from 'esbuild';
import {heroineRuntimeProfile} from '../preview/neural/heroine-runtime-profile.mjs';
import {createHash} from 'node:crypto';
import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {buildVideoSelfies} from './build-video-selfies.mjs';
import {planVerifiedV3Speech} from './stage-verified-v3-speech.mjs';
import {stageMobile540} from './stage-mobile-540.mjs';
import {stageGraphics} from './stage-video-graphics-v1.mjs';
import {MARKO_ENABLED} from '../shared/companions.mjs';
import {assertVideoCompanionsClean,reuseLegacyVideoCompanions,copyEnabledSharedVideoAssets,videoCompanionIds as ids} from './video-companion-output.mjs';
const exec=promisify(execFile), digest=data=>createHash('sha256').update(data).digest('hex');
const output=resolve(process.argv[2]??'dist/video-mode');
await assertVideoCompanionsClean(output);
await mkdir(join(output,'portraits'),{recursive:true});
await build({entryPoints:['src/ai/local-piper.worker.js'],bundle:true,format:'esm',target:'safari17',minify:true,outfile:join(output,'local-piper.worker.js')});
const shell=['index.html','preview.css','preview.js','local-piper.worker.js'];
for(const name of ['h264-packed-core.mjs','h264-packed-core.wasm']){
 await cp('preview/neural/ffmpeg-wasm/runtime/'+name,join(output,name));
 shell.push(name);
}
// Link the full corresponding source in the repository; the Pages payload
// includes the license and rebuild instructions but not the source archive.
for(const name of ['README.md','COPYING.LGPLv2.1']){
 await mkdir(join(output,'ffmpeg-wasm'),{recursive:true});
 await cp('preview/neural/ffmpeg-wasm/'+name,join(output,'ffmpeg-wasm',name));
}

await cp('preview/neural/index.html',join(output,'index.html'));
const css=await Promise.all(['preview/neural/preview.css','preview/neural/handheld-v1.css','src/call-photos.css','preview/neural/photos-v3.css'].map(f=>readFile(f,'utf8')));
await writeFile(join(output,'preview.css'),css.join('\n'));
await copyEnabledSharedVideoAssets('public/photos-v2',join(output,'photos-v2'));
await cp('assets-src/neural-video/REAL-ESRGAN-LICENSE.txt',join(output,'REAL-ESRGAN-LICENSE.txt'));
shell.push(...['book','cup','dinner','guitar','window'].map(name=>'photos-v2/'+name+'.webp'));
await copyEnabledSharedVideoAssets('public/voice',join(output,'voice'),{exclude:file=>file.endsWith(ACTIVE_HEROINE.voice.model+'.onnx')});
const tasks=[],packs=[];
const media=(...args)=>exec('ffmpeg',['-hide_banner','-loglevel','error','-y','-threads','2','-filter_threads','1',...args],{maxBuffer:1_000_000});
const paintedStates={listen:'listen',think:'think',smile:'smile',empathy:'empathy',greet:'hello',farewell:'goodbye'};
const leonidFaces=new Set(['mira-1','marko-1']);
const existingMedia=process.env.NEURAL_PREVIEW_REUSE_MEDIA;
let speechV3,mobile432=null,mobile540,mobile720;
if(ACTIVE_HEROINE.mode==='validated-phone'){
 const {validatePhoneIntake}=await import('./validate-heroine-phone.mjs');
 const {readFile}=await import('node:fs/promises');
 const gate=await validatePhoneIntake(JSON.parse(await readFile(ACTIVE_HEROINE.phoneIntake,'utf8')));
 if(!gate.pass)throw Error('Heroine phone intake failed; activation blocked');
 throw Error('Phone motion intake passed; signed dialogue/runtime staging still required');
}
if(ACTIVE_HEROINE.mode==='validated-master'){
 if(existingMedia)throw Error('Legacy media reuse is forbidden for a replacement heroine');
 const {stageValidatedHeroine}=await import('./stage-heroine-release.mjs');
 const staged=await stageValidatedHeroine(output);
 ({speechV3,mobile432,mobile540,mobile720}=staged);shell.push(staged.poster);
}else{
 if(ACTIVE_HEROINE.mode!=='legacy')throw Error('Unknown heroine release mode');
if(existingMedia){
 await reuseLegacyVideoCompanions(resolve(existingMedia),output);
 shell.push(...ids.map(id=>'portraits/'+id+'.webp'));
}else{
for(const version of [1,2,4])for(const id of ids){
 const root=heroinePackSource(version,id);
 const dir=join(output,'media-r5','neural-packs','v'+version,id);
 const manifest=JSON.parse(await readFile(version===4&&id===ACTIVE_HEROINE.id?heroineManifestPath():join(root,'manifest.json')));
 await mkdir(dir,{recursive:true});
 const clips=[...Object.values(manifest.assets),...manifest.phrases];
 for(const p of clips)tasks.push(async()=>{
   let src=join(root,p.file);const dst=join(dir,p.file);
   if(version===4){
     const authored=await readFile(src);
     if(authored.length!==p.bytes||digest(authored)!==p.sha256)throw Error('Invalid v4 source: '+id+'/'+p.file);
   }
   const state=Object.keys(manifest.assets).find(key=>manifest.assets[key]===p);
   const leonid=version===4&&leonidFaces.has(id)&&Object.hasOwn(paintedStates,state);
   if(leonid){
     src=join('status','review','neural-v4','clips',id+'-'+paintedStates[state]+'.mp4');
     const {stdout}=await exec('ffprobe',['-v','error','-show_streams','-show_format','-of','json',src]);
     const info=JSON.parse(stdout),[track]=info.streams;
     if(info.streams.length!==1||track?.codec_name!=='h264'||track.width!==720||track.height!==1280||
        !Number.isFinite(Number(info.format.duration)))throw Error('Invalid silent Leonid state: '+src);
     p.durationMs=Math.round(Number(info.format.duration)*1000);
     p.source='leonid-v4';
     p.voiced=false;
   }
   // Convert only Inal’s untagged limited BT.601-derived source. Leonid’s
   // authored state colors and motion are preserved without re-encoding.
   const editList=version===4&&!leonid?['-ignore_editlist','1']:[];
   if(leonid)await cp(src,dst);
   else await media(...editList,'-i',src,'-map','0:v:0','-an',
     '-vf','colorspace=ispace=bt470bg:irange=tv:iprimaries=bt709:itrc=iec61966-2-1:all=bt709:range=tv:format=yuv420p,eq=contrast=1.05:saturation=1.07:brightness=-0.004,setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
     '-c:v','libx264','-preset','veryfast','-crf','22','-threads','2','-pix_fmt','yuv420p',
     '-x264-params','colorprim=bt709:transfer=bt709:colormatrix=bt709',
     '-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',
     '-movflags','+faststart',dst);
   if(p.text){
     // v4 is fragmented MP4; FFmpeg may drop the AAC samples unless we
     // ignore the edit list. The authored track itself begins at zero.
     // copyinkf also preserves non-key AAC packets in these fragments.
     // Older HD files use the matching (packet-identical) SD AAC track.
     const from=version===4?src:join(heroinePackSource(1,id),p.file);
     const audio=dst.replace(/\.mp4$/,'.m4a');
     await media(...editList,'-i',from,'-map','0:a:0','-vn','-c:a','copy',...(version===4?['-copyinkf']:[]),'-movflags','+faststart',audio);
     if((await readFile(audio)).length<1024)throw Error('Missing AAC: '+id+'/'+p.file);
   }
   const bytes=await readFile(dst);
   p.bytes=bytes.length;p.sha256=digest(bytes);
   if(p.bytes>2*1024*1024)throw Error('Preview clip exceeds cap: '+p.file);
 });
 packs.push({manifest,clips,dir,id});
}
const workers=Number(process.env.NEURAL_BUILD_JOBS??4);
await Promise.all(Array.from({length:Math.max(1,Math.min(8,workers))},async()=>{while(tasks.length)await tasks.shift()();}));
for(const {manifest,clips,dir,id} of packs){
 const data=JSON.stringify(manifest,null,2)+'\n';
 const payload=clips.reduce((n,clip)=>n+clip.bytes,Buffer.byteLength(data));
 if(payload>(manifest.version===4?32_000_000:manifest.version===2?8_000_000:10*1024*1024))throw Error('Preview pack exceeds cap: '+id+' '+payload);
 await writeFile(join(dir,'manifest.json'),data);
 if(manifest.version===4){
   const poster='portraits/'+id+'.webp';
   await media('-i',join(dir,manifest.assets.listen.file),'-frames:v','1','-vf','scale=360:640','-c:v','libwebp','-quality','85',join(output,poster));
   shell.push(poster);
 }
}
}
speechV3=await planVerifiedV3Speech(output,heroineSpeechRoot());
const grade=process.env.NEURAL_GRAPHICS_V1!=='0';
mobile540=process.env.NEURAL_MOBILE_540!=='0'?
  (grade?await stageGraphics(output,speechV3,540):await stageMobile540(output,speechV3)):null;
mobile720=grade?await stageGraphics(output,speechV3,720):null;
if(mobile720){
  // Match the incoming poster to the corrected listening frame.
  for(const id of ids){
    const dir=join(output,mobile720.path,'neural-packs','v4',id);
    const authored=JSON.parse(await readFile(join(dir,'manifest.json'),'utf8')).assets.listen;
    await media('-i',join(dir,authored.file),'-frames:v','1','-vf','scale=360:640','-c:v','libwebp','-quality','85',join(output,'portraits',id+'.webp'));
  }
}
}
const companionCorpusPlugin={name:'enabled-companion-corpora',setup(builder){
 if(MARKO_ENABLED)return;
 builder.onResolve({filter:/local-dialog[/]marko[.]json$/},()=>({path:'marko',namespace:'disabled-companion-corpus'}));
 builder.onLoad({filter:/.*/,namespace:'disabled-companion-corpus'},()=>({contents:'{}',loader:'json'}));
}};
const dialogueRuntimePlugin={name:'configured-dialogue-runtime',setup(builder){
 // This projection is calculated from the selected, validated profile at build
 // time, preventing duplicate raw inventory and sorting/validation allocations
 // in the parent and iframe. The source/dev preview uses the same projection.
 builder.onResolve({filter:/^\.\/heroine-runtime-profile[.]mjs$/},()=>({path:'dialogue',namespace:'heroine-dialogue-runtime'}));
 builder.onLoad({filter:/.*/,namespace:'heroine-dialogue-runtime'},()=>{
  const {scenario,...base}=heroineRuntimeProfile();
  // Serialize each of the seven groups independently. No startup or cross-
  // group parse, and no decoded arrays retained between turns.
  const packed=Object.fromEntries(Object.entries(scenario).map(([key,lines])=>[key,JSON.stringify(lines)]));
  const contents=`import {transientScenarioBank} from './heroine-scenario-bank.mjs';const profile=${JSON.stringify(base)};const freezeBank=bank=>{for(const lines of Object.values(bank))Object.freeze(lines);return Object.freeze(bank);};for(const key of ['signed','direct','additional'])freezeBank(profile[key]);Object.freeze(profile.preferred);profile.scenario=transientScenarioBank(${JSON.stringify(packed)});Object.freeze(profile);export function heroineRuntimeProfile(){return profile;}`;
  return {contents,loader:'js',resolveDir:resolve('preview/neural')};
 });
}};
await build({entryPoints:['preview/neural/entry.js'],bundle:true,format:'esm',target:'safari17',charset:'utf8',minify:true,plugins:[companionCorpusPlugin,dialogueRuntimePlugin],
  define:{'import.meta.env.BASE_URL':'"./"','__VERIFIED_V3_RELEASE__':JSON.stringify(speechV3),'__MOBILE_432_RELEASE__':JSON.stringify(mobile432),'__MOBILE_540_RELEASE__':JSON.stringify(mobile540),'__MOBILE_720_RELEASE__':JSON.stringify(mobile720)},outfile:join(output,'preview.js')});
await buildVideoSelfies(output,ids);
const hash=createHash('sha256');
for(const name of shell)hash.update(await readFile(join(output,name)));
await build({entryPoints:['preview/neural/offline-template.js'],bundle:true,format:'iife',target:'safari17',minify:true,
  define:{__BUILD__:JSON.stringify(hash.digest('hex').slice(0,16)),__SHELL__:JSON.stringify(shell)},outfile:join(output,'offline.js')});
await assertVideoCompanionsClean(output);
