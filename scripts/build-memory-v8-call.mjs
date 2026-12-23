import {build} from 'esbuild';
import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile,cp} from 'node:fs/promises';
import {resolve,join} from 'node:path';

const [tree,outArg]=process.argv.slice(2);
const useWasm=process.env.V8_WASM_CANDIDATE==='1';
if(!tree||!outArg)throw Error('Usage: build-memory-v8-call.mjs <application checkout> <isolated output>');
const src=resolve(tree), root=resolve(outArg), source=resolve('status/review/neural-v8-clips');
const portrait='mira-1', media='media-v8-1080-0000000000000000/';
const folder=join(root,media,'neural-packs','v8',portrait);
const assets={};
const stateNames=['listen','think','smile','empathy','hello','quiet-laugh','surprise','nod','no','side-glance','yawn','night-listen','night-smile'];
const index=JSON.parse(await readFile(join(source,'index.json')));
const qa=JSON.parse(await readFile(join(source,'decoded-qa.json')));
const sha=b=>createHash('sha256').update(b).digest('hex');
if(index.width!==1080||index.height!==1920||index.fps!==25)throw Error('V8 source is not 1080×1920 / 25 fps');
await mkdir(folder,{recursive:true});
await mkdir(join(root,'portraits-v8'),{recursive:true});
for(const key of stateNames){
 const p=index.portraits[portrait].states[key];
 if(p!==`clips/${portrait}/${key}.mp4`)throw Error('Unexpected V8 path');
 const bytes=await readFile(join(source,p)), expected=qa.portraits[portrait].states[key];
 if(sha(bytes)!==expected.sha256)throw Error('V8 source checksum mismatch '+key);
 const file='state-'+key+'.mp4';
 assets[key==='hello'?'greet':key]={file,bytes:bytes.length,sha256:expected.sha256,durationMs:expected.frames*40};
 await writeFile(join(folder,file),bytes);
}
assets.farewell=assets.nod;
const content=Buffer.from(JSON.stringify({version:8,portraitId:portrait,actor:'mira',width:1080,height:1920,assets,phrases:[]}));
await writeFile(join(folder,'manifest.json'),content);
const release={path:media,graded:true,portraits:{[portrait]:{bytes:content.length,sha256:sha(content)}}};
const replace=(s,a,b)=>{
 if(s.split(a).length!==2)throw Error('Adapter marker changed: '+a);
 return s.replace(a,b);
};
// Both revisions get the exact same test-only source tier. The committed
// 540/720 production limits and choice are not modified by the review build.
await build({entryPoints:[join(src,'preview/neural/entry.js')],bundle:true,format:'esm',target:'safari17',
 minify:true,define:{'import.meta.env.BASE_URL':'"./"',__VERIFIED_V3_RELEASE__:'null',__MOBILE_540_RELEASE__:'null',
 __MOBILE_720_RELEASE__:'null',__V8_MOBILE_720_RELEASE__:'null',__V8_MOBILE_540_RELEASE__:'null'},
 plugins:[{name:'native-v8-review-tier',setup(b){
  b.onLoad({filter:/preview\/neural\/entry\.js$/},async args=>{
   let text=await readFile(args.path,'utf8');
   text=replace(text,'const mediaChoices=videoMediaReleases({',`const baseMediaChoices=videoMediaReleases({`);
   text=replace(text,'const compact=wantsCompact&&mediaChoices.length>0;',
     `const mediaChoices=game.real?[{release:${JSON.stringify(release)},variant:'native-1080',grade:true}]:baseMediaChoices; const compact=wantsCompact&&mediaChoices.length>0;`);
   // The existing FFmpeg core explicitly rejects 1920 lines, so use the
   // app's own native single-video backend in both comparison arms.
   text=replace(text,'const decoded=compact&&!game.fallback3D&&typeof WebAssembly===\'object\';',useWasm?'const decoded=true;':'const decoded=false;');
   return {contents:text,loader:'js'};
  });
  b.onLoad({filter:/src\/ai\/neural-single-player\.mjs$/},async args=>{
   let text=await readFile(args.path,'utf8');
   // WPE's automatic Blob ring buffers can misread MP4 byte ranges.
   // Wait for metadata before calling play, which otherwise promotes preload to auto.
   text=replace(text,"video.preload='auto'","video.preload='metadata'");
   text=replace(text,'Promise.resolve(video.play()).then(()=>{', 'listen("loadedmetadata",()=>{ if (valid()) Promise.resolve(video.play()).then(()=>{');
   text=replace(text,'},error);','},error); });');
   return {contents:text,loader:'js'};
  });
  b.onLoad({filter:/src\/ai\/neural-pack-v1\.js$/},async args=>{
   let text=await readFile(args.path,'utf8');
   text=replace(text,'raw.bytes>2*1024*1024','raw.bytes>4*1024*1024');
   text=replace(text,"variant==='mobile-540'?540:0", "variant==='mobile-540'?540:variant==='native-1080'?1080:0");
   text=replace(text,'),manifestBytes)>12_000_000)',"),manifestBytes)>(variant==='native-1080'?48_000_000:12_000_000))");
   return {contents:text,loader:'js'};
  });
 }}],outfile:join(root,'preview.js')});
await cp(join(src,'preview/neural/index.html'),join(root,'v8.html'));
const styles=await Promise.all(['preview/neural/preview.css','preview/neural/handheld-v1.css','src/call-photos.css','preview/neural/photos-v3.css'].map(p=>readFile(join(src,p),'utf8')));
await writeFile(join(root,'preview.css'),styles.join('\n'));
await sharp(resolve('status/review/neural-v8-bases/portraits/mira-1.png')).resize(540,960).webp({quality:86}).toFile(join(root,'portraits-v8',portrait+'.webp'));
const shell=['v8.html','preview.js','preview.css','portraits-v8/mira-1.webp'];
if(useWasm)for(const file of ['h264-packed-core.mjs','h264-packed-core.wasm']){
 await cp(join(src,'preview/neural/ffmpeg-wasm/runtime',file),join(root,file));shell.push(file);
}
const key=createHash('sha256');for(const p of shell)key.update(await readFile(join(root,p)));
await writeFile(join(root,'offline.js'),(await readFile(join(src,'preview/neural/offline-template.js'),'utf8')).replace('__BUILD__',key.digest('hex').slice(0,16)).replace('__SHELL__',JSON.stringify(shell)));
await writeFile(join(root,'index.html'),'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{display:block;width:100vw;height:100dvh;border:0}</style><iframe src="./v8.html?game=1&real=1&face=mira-1" allow="autoplay;microphone"></iframe>');
