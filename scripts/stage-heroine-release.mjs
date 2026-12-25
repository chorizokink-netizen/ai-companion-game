import {createHash} from 'node:crypto';
import {lstat,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {ACTIVE_HEROINE,heroineManifestPath,isHeroineId} from '../shared/heroine-config.mjs';
import {readNeuralManifest} from '../src/ai/neural-pack-v1.js';
import {inspectHeroineMedia,validateHeroine} from './validate-heroine.mjs';
import {verifyBoundedReleaseEvidence} from './validate-heroine-bounded-evidence.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const states=['listen','think','smile','empathy','greet','farewell'];
const cap=2*1024*1024;
const fileName=/^[a-z0-9][a-z0-9-]{0,55}\.mp4$/;
const check=(condition,message)=>{if(!condition)throw Error('Heroine release: '+message);};
export function heroineRuntimeInventory(master,version){
  const phrases=version===4?master.phrases:master.phrases.slice(0,23);
  return {assets:Object.fromEntries(states.map(key=>[key,{...master.assets[key]}])),phrases:phrases.map(p=>({...p}))};
}
function configMatches(master,config){
  check(config.mode==='validated-master'&&isHeroineId(config.id)&&config.runtime.width===1080&&config.runtime.height===1920,'invalid candidate master config');
  check(master.portraitId===config.id&&master.actor==='mira'&&master.width===1080&&master.height===1920&&master.fps===30,'candidate identity/master resolution or cadence mismatch');
  const voice=master.voiceProfile??{};
  check(voice.model===config.voice.model&&String(voice.speaker).toLowerCase()===config.voice.speaker&&voice.sid===config.voice.speakerId,'candidate voice does not match configured fallback');
  check(config.speech.subtitles==='phrase.text'&&config.speech.dialogue==='signed-uk','unsupported dialogue/subtitle mapping');
}
async function readVerified(dir,desc){
  check(desc&&/^[a-z0-9][a-z0-9.-]{1,63}$/.test(desc.file)&&!desc.file.includes('..'),'unsafe runtime name');
  const path=join(dir,desc.file);const st=await lstat(path);check(st.isFile()&&!st.isSymbolicLink(),'non-regular runtime file');const body=await readFile(path);check(body.length===desc.bytes&&body.length<=cap&&sha(body)===desc.sha256,'runtime source bytes mismatch '+desc.file);return {path,body};
}
// Inal prepares the encoded runtime assets. Build validates and copies exact
// bytes only: never auto-transcode, resize or substitute the authored media.
export async function inspectBoundedRuntime(master,masterDir,runtimeDir,{inspect=inspectHeroineMedia}={}){
 const raw=await readFile(join(runtimeDir,'manifest.json'));check(raw.length<=48*1024,'runtime manifest cap');const manifest=JSON.parse(raw);
 check(manifest.portraitId===master.portraitId&&manifest.version===4&&manifest.actor==='mira'&&manifest.width===540&&manifest.height===960&&manifest.fps===30&&manifest.nativeMuxed===true,'expected exact 540x960 native 30fps muxed runtime');
 check(manifest.masterManifestSha256===sha(await readFile(join(masterDir,'manifest.json'))),'runtime not tied to master manifest');
 const expected=heroineRuntimeInventory(master,4),all=[];check(Object.keys(manifest.assets??{}).length===states.length&&manifest.phrases?.length===53,'incomplete runtime roster');
 for(const name of states)all.push([manifest.assets[name],expected.assets[name],false]);
 for(let i=0;i<53;i++)all.push([manifest.phrases[i],expected.phrases[i],true]);
 const files=new Map();let total=raw.length,startup=raw.length;const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);const packetSame=(a,b)=>a.pcmSha256===b.pcmSha256&&a.samples===b.samples&&same(a.packets,b.packets)&&a.packetPts.every((v,i)=>Math.abs(v-b.packetPts[i])<=1/48000);
 for(const [m,source,voiced] of all){
  check(m?.file&&source&&fileName.test(m.file)&&m.durationMs===source.durationMs&&Boolean(m.voiced)===voiced&&m.masterSha256===source.sha256,'runtime clip does not bind exact master');
  if(voiced)check(m.id===source.id&&m.text===source.text&&same(m.tags,source.tags)&&m.tier===source.tier,'runtime signed phrase mismatch');
  const {path,body}=await readVerified(runtimeDir,m);check(!files.has(m.file),'duplicate runtime clip');
  const meta=await inspect.probe(path),v=meta.streams.filter(x=>x.codec_type==='video'),a=meta.streams.filter(x=>x.codec_type==='audio');
  check(v.length===1&&meta.streams.length===1+a.length&&v[0].codec_name==='h264'&&v[0].width===540&&v[0].height===960&&v[0].pix_fmt==='yuv420p'&&v[0].sample_aspect_ratio==='1:1'&&v[0].avg_frame_rate==='30/1'&&v[0].r_frame_rate==='30/1'&&Math.abs(Number(v[0].duration)*1000-m.durationMs)<=34,'wrong actual decoder shape/cadence '+m.file);
  const f=await inspect.frames(path,30);check(f.count===Math.round(m.durationMs*30/1000)&&f.unique>=Math.ceil(f.count*.95),'runtime frame grid/uniqueness mismatch '+m.file);
  check(voiced?a.length===1&&a[0].codec_name==='aac'&&Number(a[0].sample_rate)===48000&&a[0].channels===1&&Math.abs(Number(a[0].duration)*1000-m.durationMs)<=80:a.length===0,'runtime audio mismatch '+m.file);
  files.set(m.file,body);total+=body.length;if(m.tier!=='background')startup+=body.length;
  if(voiced){
   const side=source.audio;check(side?.file===m.file.replace(/\.mp4$/,'.m4a')&&m.audio?.bytes===side.bytes&&m.audio?.sha256===side.sha256,'runtime sidecar not exact master AAC');
   const original=await readVerified(masterDir,side),actual=await readVerified(runtimeDir,{...m.audio,file:side.file});check(sha(original.body)===sha(actual.body)&&packetSame(await inspect.audio(path),await inspect.audio(original.path)),'native muxed audio changed '+m.file);
   files.set(side.file,actual.body);total+=actual.body.length;if(m.tier!=='background')startup+=actual.body.length;
  }
 }
 const poster=await readVerified(runtimeDir,manifest.poster);check(manifest.poster.file==='poster.webp','missing bounded static poster');const p=await inspect.probe(poster.path),pv=p.streams[0];check(pv?.width<=540&&pv?.height<=960&&pv?.width>0&&pv?.height>0,'oversized static poster');
 const names=await readdir(runtimeDir,{withFileTypes:true});const allowed=new Set(['manifest.json','poster.webp',...files.keys()]);check(names.length===allowed.size&&names.every(e=>e.isFile()&&!e.isSymbolicLink()&&allowed.has(e.name)),'unlisted runtime files');
 check(total<=12_000_000&&startup<=12_000_000,'handset pack exceeds 12 MB');return {raw,manifest,files,poster:poster.body,total,startup};
}
export async function stageValidatedHeroine(output){
 const config=ACTIVE_HEROINE,manifestPath=resolve(heroineManifestPath());check(config.runtime.assetLayout==='validated-master','candidate layout must be validated-master');check(!(await lstat(manifestPath)).isSymbolicLink(),'manifest is a symlink');
 const source=dirname(manifestPath),manifestBytes=await readFile(manifestPath),master=JSON.parse(manifestBytes);configMatches(master,config);
 check((await validateHeroine(manifestPath,{evidencePath:join(source,'qa.json'),expected:config})).pass===true,'candidate master intake failed');check(sha(await readFile(manifestPath))===sha(manifestBytes),'manifest changed after intake');
 const runtime=await inspectBoundedRuntime(master,source,join(dirname(source),'runtime-540'));
 verifyBoundedReleaseEvidence(JSON.parse(await readFile(`status/review/${config.id}-runtime/release-evidence.json`)),{id:config.id,masterSha256:sha(manifestBytes),runtimeSha256:sha(runtime.raw)});
 const id=config.id,path='media-mobile-540-'+sha(runtime.raw).slice(0,16)+'/',dir=join(output,path,'neural-packs','v4',id);await mkdir(dir,{recursive:true});
 const parsed=readNeuralManifest(runtime.manifest,id,'https://audit.invalid/',4,runtime.raw.length,'mobile-540');check(parsed.phrases.length===53,'runtime phrase loss');
 for(const [file,body] of runtime.files)await writeFile(join(dir,file),body);await writeFile(join(dir,'manifest.json'),runtime.raw);
 const poster=join(output,'portraits',id+'.webp');await mkdir(dirname(poster),{recursive:true});await writeFile(poster,runtime.poster);
 return {speechV3:null,mobile540:{path,portraits:{[id]:{bytes:runtime.raw.length,sha256:sha(runtime.raw)}}},mobile720:null,poster:'portraits/'+id+'.webp'};
}
