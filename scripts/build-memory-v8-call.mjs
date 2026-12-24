import {build} from 'esbuild';import sharp from 'sharp';import {createHash} from 'node:crypto';import {mkdir,readFile,writeFile,cp} from 'node:fs/promises';import {resolve,join} from 'node:path';import {execFileSync} from 'node:child_process';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';
const [tree,outArg]=process.argv.slice(2);if(!tree||!outArg)throw Error('usage: build-memory-v8-call <tree> <output>');
const src=resolve(tree),root=resolve(outArg),source=join(src,'status/review/neural-v8-clips');
const portrait='mira-2',path='media-v8-1080/neural-packs/v8/mira-2/',folder=join(root,path),assets={};
const names=['listen','think','smile','empathy','hello','quiet-laugh','surprise','nod','no','side-glance','yawn','night-listen','night-smile'];
const index=JSON.parse(await readFile(join(source,'index.json'))),qa=JSON.parse(await readFile(join(source,'decoded-qa.json')));
const sha=b=>createHash('sha256').update(b).digest('hex');if(index.width!==1080||index.height!==1920||index.fps!==25)throw Error('Incorrect V8 source');
await mkdir(folder,{recursive:true});await mkdir(join(root,'portraits-v8'),{recursive:true});
const derivative=join(src,'status/review/memory-v8-call/mira2/voiced30-derivative');
const states=JSON.parse(await readFile(join(derivative,'state30/proof.json')));
const speech=JSON.parse(await readFile(join(derivative,'output/manifest.json')));
if(!speech.diagnosticOnly||speech.productionApproved||speech.portrait!==portrait)throw Error('Derivative review flag missing');
for(const key of names){const original=index.portraits[portrait].states[key];if(original!==`clips/${portrait}/${key}.mp4`)throw Error('Unexpected original path');const originalBytes=await readFile(join(source,original));if(sha(originalBytes)!==qa.portraits[portrait].states[key].sha256)throw Error('Original V8 changed');const expected=states.find(row=>row.state===key);if(!expected||expected.width!==1080||expected.height!==1920||expected.fps!==30||expected.decodedInteriorDuplicateAdjacentPairs!==0||Math.abs(expected.durationErrorMs)>17)throw Error('Missing reviewed derived state '+key);const bytes=await readFile(join(derivative,'state30',key+'.mp4'));if(bytes.length!==expected.bytes||sha(bytes)!==expected.sha256)throw Error('Derivative state checksum mismatch');const file='state-'+key+'.mp4';assets[key==='hello'?'greet':key]={file,bytes:bytes.length,sha256:expected.sha256,durationMs:Math.round(expected.seconds*1000)};await writeFile(join(folder,file),bytes);}
assets.farewell=assets.nod;
const phrases=[],muxReceipts=[];const mux=process.env.V8_MUX_EXACT_AUDIO==='1';const sourceMouth=process.env.V8_SOURCE_MOUTH_DIAGNOSTIC==='1';
const mouthRoot=join(src,'status/review/memory-v8-call/mira2/articulation-source-mouth');const mouthProof=sourceMouth?JSON.parse(await readFile(join(mouthRoot,'review','summary.json'))):null;
const packetHash=(file,stream)=>execFileSync('ffmpeg',['-v','error','-i',file,'-map',stream,'-c','copy','-f','hash','-hash','sha256','-'],{encoding:'utf8'}).trim();
for(const spec of speech.portraits[portrait].phrases){if(spec.fps!==30||spec.sourcePx.join('x')!=='1080x1920')throw Error('Incorrect derivative speech');const file='say-'+spec.id+'.mp4',audioFile='say-'+spec.id+'.m4a';let video=await readFile(join(derivative,'output',file));const audio=await readFile(join(derivative,'output',audioFile));if(video.length!==spec.bytes||sha(video)!==spec.sha256||audio.length!==spec.audioBytes||sha(audio)!==spec.audioSha256||spec.sourceAudioSha256!==spec.audioSha256)throw Error('Derivative speech checksum mismatch');if(sourceMouth){const receipt=mouthProof.find(x=>x.id===spec.id);if(!receipt||receipt.productionApproved!==false||receipt.resolution!=='1080x1920'||receipt.fps!==30||receipt.oldDonorPixelCount!==0||receipt.audioSha256!==spec.audioSha256||receipt.rawOutsideExpandedMouthMax!==0||!receipt.rawEndpointsIdentical)throw Error('Source-mouth diagnostic proof rejected');const revised=await readFile(join(mouthRoot,'candidate',file)),exactAudio=await readFile(join(mouthRoot,'candidate',audioFile));if(sha(revised)!==receipt.videoSha256||sha(exactAudio)!==spec.audioSha256||revised.length!==receipt.encodedBytes)throw Error('Source-mouth media mismatch');video=revised;}let delivery=video;
 if(mux){const temp=await mkdtemp(join(tmpdir(),'mira-v8-mux-'));try{
  const v=join(temp,'v.mp4'),a=join(temp,'a.m4a'),o=join(temp,'o.mp4');
  await writeFile(v,video);await writeFile(a,audio);
  execFileSync('ffmpeg',['-v','error','-i',v,'-i',a,'-map','0:v:0','-map','1:a:0','-c','copy','-movflags','+faststart',o]);
  const srcVideo=packetHash(v,'0:v:0'),srcAudio=packetHash(a,'0:a:0'),muxVideo=packetHash(o,'0:v:0'),muxAudio=packetHash(o,'0:a:0');
  if(srcVideo!==muxVideo||srcAudio!==muxAudio)throw Error('Encoded packet content changed during mux');
  const media=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',o],{encoding:'utf8'}));
  const vs=media.streams.find(x=>x.codec_type==='video'),as=media.streams.find(x=>x.codec_type==='audio');
  if(vs?.width!==1080||vs.height!==1920||vs.r_frame_rate!=='30/1'||as?.codec_name!=='aac')throw Error('Mux native dimensions, frame rate or AAC missing');
  delivery=await readFile(o);muxReceipts.push({id:spec.id,sourceVideoSha256:sha(video),priorDiagnosticSha256:spec.sha256,sourceMouthDiagnostic:sourceMouth,sourceAudioSha256:spec.audioSha256,videoPacketHash:srcVideo,audioPacketHash:srcAudio,muxVideoPacketHash:muxVideo,muxAudioPacketHash:muxAudio,muxSha256:sha(delivery),streams:[{codec:vs.codec_name,width:vs.width,height:vs.height,fps:vs.r_frame_rate,duration:vs.duration},{codec:as.codec_name,duration:as.duration}]});
 }finally{await rm(temp,{recursive:true,force:true});}}
 await writeFile(join(folder,file),delivery);await writeFile(join(folder,audioFile),audio);phrases.push({file,id:spec.id,text:spec.text,tags:spec.tags,bytes:delivery.length,sha256:sha(delivery),nativeMux:mux,durationMs:spec.durationMs,audio:{file:audioFile,bytes:spec.audioBytes,sha256:spec.audioSha256}});}
if(phrases.length!==3)throw Error('Three recorded diagnostic pairs required');if(mux)await writeFile(join(root,'mux-proof.json'),JSON.stringify(muxReceipts,null,2));
const pack={version:8,portraitId:portrait,actor:'mira',width:1080,height:1920,fps:30,assets,phrases};await writeFile(join(folder,'manifest.json'),JSON.stringify(pack));
const nativeDirect=process.env.V8_NATIVE_DIRECT==='1';const wasm=!nativeDirect&&process.env.V8_WASM_CANDIDATE==='1';
await build({entryPoints:[join(src,'preview/neural/entry.js')],bundle:true,format:'esm',target:'safari17',minify:true,define:{'import.meta.env.BASE_URL':'"./"',__VERIFIED_V3_RELEASE__:'null',__MOBILE_540_RELEASE__:'null',__MOBILE_720_RELEASE__:'null',__MIRA2_V8_DIAGNOSTIC__:JSON.stringify({wasm,nativeDirect,path,pack})},outfile:join(root,'preview.js')});
await cp(join(src,'preview/neural/index.html'),join(root,'v8.html'));
const styles=await Promise.all(['preview/neural/preview.css','preview/neural/handheld-v1.css','src/call-photos.css','preview/neural/photos-v3.css'].map(p=>readFile(join(src,p),'utf8')));await writeFile(join(root,'preview.css'),styles.join('\n'));
await sharp(join(src,'status/review/neural-v8-bases/portraits/mira-2.png')).resize(540,960).webp({quality:86}).toFile(join(root,'portraits-v8/mira-2.webp'));
if(wasm)for(const file of ['h264-packed-core.mjs','h264-packed-core.wasm'])await cp(join(src,'preview/neural/ffmpeg-wasm/runtime',file),join(root,file));
await writeFile(join(root,'index.html'),'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{display:block;width:100vw;height:100dvh;border:0}</style><iframe src="./v8.html?game=1&face=mira-2" allow="autoplay;microphone"></iframe>');
