import {build} from 'esbuild';import sharp from 'sharp';import {createHash} from 'node:crypto';import {mkdir,readFile,writeFile,cp} from 'node:fs/promises';import {resolve,join} from 'node:path';
const [tree,outArg]=process.argv.slice(2);if(!tree||!outArg)throw Error('usage: build-memory-v8-call <tree> <output>');
const src=resolve(tree),root=resolve(outArg),source=join(src,'status/review/neural-v8-clips');
const portrait='mira-2',path='media-v8-1080/neural-packs/v8/mira-2/',folder=join(root,path),assets={};
const names=['listen','think','smile','empathy','hello','quiet-laugh','surprise','nod','no','side-glance','yawn','night-listen','night-smile'];
const index=JSON.parse(await readFile(join(source,'index.json'))),qa=JSON.parse(await readFile(join(source,'decoded-qa.json')));
const sha=b=>createHash('sha256').update(b).digest('hex');if(index.width!==1080||index.height!==1920||index.fps!==25)throw Error('Incorrect V8 source');
await mkdir(folder,{recursive:true});await mkdir(join(root,'portraits-v8'),{recursive:true});
for(const key of names){const p=index.portraits[portrait].states[key];if(p!==`clips/${portrait}/${key}.mp4`)throw Error('Unexpected V8 path');const bytes=await readFile(join(source,p)),expected=qa.portraits[portrait].states[key];if(sha(bytes)!==expected.sha256)throw Error('Original V8 source checksum mismatch '+key);const file='state-'+key+'.mp4';assets[key==='hello'?'greet':key]={file,bytes:bytes.length,sha256:expected.sha256,durationMs:expected.frames*40};await writeFile(join(folder,file),bytes);}
assets.farewell=assets.nod;const pack={version:8,portraitId:portrait,actor:'mira',width:1080,height:1920,assets,phrases:[]};await writeFile(join(folder,'manifest.json'),JSON.stringify(pack));
const nativeDirect=process.env.V8_NATIVE_DIRECT==='1';const wasm=!nativeDirect&&process.env.V8_WASM_CANDIDATE==='1';
await build({entryPoints:[join(src,'preview/neural/entry.js')],bundle:true,format:'esm',target:'safari17',minify:true,define:{'import.meta.env.BASE_URL':'"./"',__VERIFIED_V3_RELEASE__:'null',__MOBILE_540_RELEASE__:'null',__MOBILE_720_RELEASE__:'null',__MIRA2_V8_DIAGNOSTIC__:JSON.stringify({wasm,nativeDirect,path,pack})},outfile:join(root,'preview.js')});
await cp(join(src,'preview/neural/index.html'),join(root,'v8.html'));
const styles=await Promise.all(['preview/neural/preview.css','preview/neural/handheld-v1.css','src/call-photos.css','preview/neural/photos-v3.css'].map(p=>readFile(join(src,p),'utf8')));await writeFile(join(root,'preview.css'),styles.join('\n'));
await sharp(join(src,'status/review/neural-v8-bases/portraits/mira-2.png')).resize(540,960).webp({quality:86}).toFile(join(root,'portraits-v8/mira-2.webp'));
if(wasm)for(const file of ['h264-packed-core.mjs','h264-packed-core.wasm'])await cp(join(src,'preview/neural/ffmpeg-wasm/runtime',file),join(root,file));
await writeFile(join(root,'index.html'),'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{display:block;width:100vw;height:100dvh;border:0}</style><iframe src="./v8.html?game=1&face=mira-2" allow="autoplay;microphone"></iframe>');
