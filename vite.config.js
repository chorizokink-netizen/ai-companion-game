import {companionCasts,companionGenders,disabledCompanionAsset,enabledCompanion,markoEnabled} from './shared/companion-roster.mjs';
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {copyFile, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {dirname,posix,resolve} from 'node:path';
import {createRequire} from 'node:module';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {CALL_BRAIN_BACKENDS} from './src/ai/call-brain-model.mjs';
import {splitRuntimeGrooms} from './scripts/split-runtime-grooms.mjs';
import {makeBootPosters} from './scripts/boot-posters.mjs';
import {callPosterFiles,rocketboxPosterFiles} from './src/call-poster.js';
import {rocketboxTopTextures as fabricFiles} from './src/rocketbox-wardrobe.js';
import {compactTalkingHead} from './scripts/compact-talkinghead.mjs';
import {callHairstyles} from './src/call-hair-catalog.js';
import {mocapPaths} from './src/call-mocap.js';
import {idleAssetPaths,idleCupPath} from './src/call-idle-catalog.js';
import {callBackdrop,callRooms} from './src/call-backdrop.js';
import {callTops as availableCallTops} from './src/call-top-options.js';


import {manifestPath as manifestUrl} from './src/model-manifest.js';

const require=createRequire(import.meta.url);
const brainOrtDir=dirname(require.resolve('onnxruntime-web',{
  paths:[dirname(require.resolve('@huggingface/transformers'))],
}));
const brainOrtFiles=['mjs','wasm'].map(ext=>'ort-wasm-simd-threaded.asyncify.'+ext);
async function buildOptionalBrain(out,buildAssets){
  const workers=buildAssets.filter(path=>/^assets\/call-brain-local\.worker-/.test(path));
  if(!workers.length) return null;
  if(workers.length!==1)throw Error('Local brain worker must have one optional entry');
  const runtime=resolve(out,'brain-runtime');
  await mkdir(runtime,{recursive:true});
  await Promise.all(brainOrtFiles.map(file=>copyFile(resolve(brainOrtDir,file),resolve(runtime,file))));
  const wllamaDir=dirname(require.resolve('@wllama/wllama'));
  const compatDir=dirname(require.resolve('@wllama/wllama-compat'));
  const wllamaFiles=['wllama.wasm','wllama-compat.wasm'];
  await copyFile(resolve(wllamaDir,'wasm/wllama.wasm'),resolve(runtime,wllamaFiles[0]));
  await copyFile(resolve(compatDir,'wasm/wllama.wasm'),resolve(runtime,wllamaFiles[1]));
  await copyFile(resolve(wllamaDir,'../LICENCE'),resolve(runtime,'Wllama-LICENSE'));
  // Include notices with the exact distributed library version.
  for(const name of ['LICENSE','ThirdPartyNotices.txt'])
    await copyFile(resolve('assets-src','brain-runtime',name),resolve(runtime,name));
  const tfDir=dirname(require.resolve('@huggingface/transformers'));
  await copyFile(resolve(tfDir,'..','LICENSE'),resolve(runtime,'Transformers-LICENSE'));
  const brainRuntimeMap={webgpu:brainOrtFiles,wasm:wllamaFiles};
  return Object.fromEntries(await Promise.all(Object.entries(CALL_BRAIN_BACKENDS).map(async ([backend,data])=>{
    const optional=[...workers,...brainRuntimeMap[backend].map(file=>'brain-runtime/'+file)];
    const runtimeAssets=Object.fromEntries(await Promise.all(optional.map(async path=>[
      path,createHash('sha256').update(await readFile(resolve(out,path))).digest('hex'),
    ])));
    const runtimeId=createHash('sha256').update(JSON.stringify(runtimeAssets)).digest('hex').slice(0,20);
    return [backend,{...data,runtimeId,runtimeAssets}];
  })));
}

function offlineRelease() {
  let out,root;
  return {
    name: 'tykho-offline-release',
    apply: 'build',
    configResolved(config) { root=config.root;out=resolve(root,config.build.outDir); },
    async closeBundle() {
      const digest = data => createHash('sha256').update(data).digest('hex');
      const htmlPath=resolve(out,'index.html');
      let html=await readFile(htmlPath).catch(error=>{if(error.code!=='ENOENT')throw error});
      if(!html)return; // Do not hide the original Rollup error if emit failed.
      const publicRoot=resolve(root,'public');
      // Vite copies public/ verbatim; prune only disabled cast assets from
      // the generated tree, never the tracked source or shared textures.
      for(const path of await readdir(publicRoot,{recursive:true})){
        if(disabledCompanionAsset(path))await rm(resolve(out,path),{recursive:true,force:true});
      }
      if(markoEnabled)await copyFile(resolve(root,'src/media/marko-decline-uk.mp3'),resolve(out,'voice/marko-decline-uk.mp3'));
      await writeFile(resolve(out,'backgrounds/lighting.json'),JSON.stringify(roomLighting,null,2)+'\n');
      const posters=await makeBootPosters(root);
      // The shell and its tiny binding code share the HTML response. The
      // main game, CSS, Three.js and all models stay off the consent path.
      const source=html.toString();
      const bootstrap=source.match(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/);
      if(!bootstrap)throw Error('Startup entry bundle missing');
      if(/<link\b[^>]*rel="modulepreload"/i.test(source))throw Error('The consent shell must not preload a JavaScript chunk before age confirmation');
      const bundle=await readFile(resolve(out,bootstrap[1]),'utf8');
      const dir=posix.dirname(bootstrap[1]);
      const code=bundle.replace(/(["'])\.\/([A-Za-z0-9_-]+\.(?:js|css))\1/g,(_,quote,file)=>quote+dir+'/'+file+quote);
      html=Buffer.from(source.replace(bootstrap[0],()=>'<script type="module">'+code+'</script>'));
      const workerPath = resolve(out, 'sw.js');
      const worker = await readFile(workerPath, 'utf8');
      const manifestPath = resolve(out, 'models/manifest.json');
      const m = JSON.parse(await readFile(manifestPath));
      if(!markoEnabled){
        delete m.characters.man;
        delete m.call.faceAtlas.man;
        delete m.call.surface.man;
        for(const file of Object.keys(m.files))if(disabledCompanionAsset(file))delete m.files[file];
      }
      // Leave the authored PNG and source manifest untouched. Production uses
      // the lossless WebP bake and revisioned checksums for offline installs.
      const lightmap = m.room.lightmap.file;
      if (lightmap.endsWith('.png')) {
        const original = await readFile(resolve(out, 'models', lightmap));
        const texture = await sharp(original).removeAlpha().webp({lossless:true,effort:6}).toBuffer();
        if (texture.length < original.length) {
          const file = lightmap.replace(/\.png$/, '.webp');
          await writeFile(resolve(out, 'models', file), texture);
          m.files[file] = {...m.files[lightmap], bytes:texture.length, sha256:digest(texture)};
          m.room.lightmap.file = file;
        }
      }
      await splitRuntimeGrooms(resolve(out,'models'),m,digest);
      const manifest = Buffer.from(JSON.stringify(m, null, 2) + '\n');
      await writeFile(manifestPath, manifest);
      const modelUrl = file => 'models/' + file + '?v=' + (m.files[file]?.sha256?.slice(0,12) ?? m.schemaVersion);
      const modelHashes = Object.fromEntries(Object.entries(m.files).map(([file, info])=>[modelUrl(file),info.sha256]));
      // Hash room stills for on-demand PWA caching, but never prefetch them
      // at install or add them to the consent path.
      const callBackdrops={};
      for(const [sex,rooms] of Object.entries(callRooms).filter(([gender])=>enabledCompanion(gender)))for(const {id} of rooms)for(const hour of [12,19]){
        const {regular,large}=callBackdrop(sex,hour,id);
        for(const [file,width,height] of [[regular,390,844],[large,1170,2532]]){
          const bytes=await readFile(resolve(out,file));
          const info=await sharp(bytes).metadata();
          if(bytes.length>250_000||info.format!=='webp'||info.width!==width||info.height!==height)
            throw Error('Invalid call backdrop: '+file);
          const sha=digest(bytes);
          modelHashes[callBackdrops[file]=file+'?v='+sha.slice(0,12)]=sha;
        }
      }
      // Spatial rooms are selected on demand after the first portrait frame.
      // Revision and integrity track the baked GLB without entering the shell.
      const callHandheldRooms={},callHandheldMotion={},handheldRoomHashes={};
      const spatialRooms={female:'handheld-rooms/mira-kitchen-v1.glb',male:'handheld-rooms/marko-loggia-v1.glb'};
      for(const [gender,file] of Object.entries(spatialRooms).filter(([gender])=>enabledCompanion(gender))){
        const bytes=await readFile(resolve(out,file));
        if(bytes.length<20||bytes.length>450_000||bytes.readUInt32LE(0)!==0x46546c67||bytes.readUInt32LE(8)!==bytes.length)
          throw Error('Invalid handheld room GLB: '+file);
        const sha=digest(bytes),url=file+'?v='+sha.slice(0,12);
        modelHashes[callHandheldRooms[gender]=url]=handheldRoomHashes[url]=sha;
      }
      for(const cast of Object.values(companionCasts))for(const role of ['walk','seat','rise']){
        const file='anims/'+cast+'-rb-handheld-'+role+'.glb',bytes=await readFile(resolve(out,file));
        if(bytes.length<20||bytes.length>48_000||bytes.readUInt32LE(0)!==0x46546c67||bytes.readUInt32LE(8)!==bytes.length)
          throw Error('Invalid handheld animation GLB: '+file);
        const sha=digest(bytes),url=file+'?v='+sha.slice(0,12);
        modelHashes[callHandheldMotion[file]=url]=handheldRoomHashes[url]=sha;
      }
      // Separate top meshes take no startup bytes: only the selected outfit
      // is fetched, using the same immutable URL/cache as the other GLBs.
      const callTops={};
      for(const file of companionGenders.flatMap(gender=>Object.values(availableCallTops[gender])).filter(Boolean)){
        const bytes=await readFile(resolve(out,file));
        if(bytes.length>400_000||bytes.readUInt32LE(0)!==0x46546c67)throw Error('Invalid call top: '+file);
        const sha=digest(bytes);
        modelHashes[callTops[file]=file+'?v='+sha.slice(0,12)]=sha;
      }
      const rocketboxTopTextures=Object.fromEntries(await Promise.all(fabricFiles.filter(file=>!disabledCompanionAsset(file)).map(async file=>{
        const bytes=await readFile(resolve(out,file));
        const {format,width,height,hasAlpha}=await sharp(bytes).metadata();
        if(format!=='webp'||width!==1024||height!==1024||hasAlpha||bytes.length>150_000)
          throw Error('Invalid 1K Rocketbox cloth: '+file);
        return [file,file+'?v='+digest(bytes).slice(0,12)];
      })));
      // Validate and version the exact wardrobe portraits, but don't add
      // any to the install cache. Only the current selection downloads.
      const callPosters=Object.fromEntries(await Promise.all([...callPosterFiles,...rocketboxPosterFiles].filter(file=>!disabledCompanionAsset(file)).map(async file=>{
        const bytes=await readFile(resolve(out,file));
        const {format,width,height,hasAlpha}=await sharp(bytes).metadata();
        const layer=file.startsWith('posters/rocketbox-wardrobe/');
        if(format!=='webp'||width!==(layer?600:390)||height!==(layer?1298:844)||Boolean(hasAlpha)!==layer||bytes.length>65_000)
          throw Error('Invalid wardrobe poster: '+file);
        return [file,file+'?v='+digest(bytes).slice(0,12)];
      })));
      const artHashes=await Promise.all([
        ['icon-1024.png',1024,1024],['icon-512.png',512,512],['icon-192.png',192,192],
        ['apple-touch-icon.png',180,180],['splash/iphone-13.png',1170,2532],
        ['splash/iphone-se.png',750,1334],['splash/iphone-se-1.png',640,1136],
      ].map(async ([file,expectedWidth,expectedHeight])=>{
        const bytes=await readFile(resolve(out,file));
        const {format,width,height,hasAlpha}=await sharp(bytes).metadata();
        if(format!=='png'||width!==expectedWidth||height!==expectedHeight||hasAlpha)
          throw Error('Invalid opaque iOS app art: '+file);
        return digest(bytes);
      }));

      const idleAnims={};
      for(const path of idleAssetPaths.filter(file=>!disabledCompanionAsset(file))){
        const bytes=await readFile(resolve(out,path));
        if(bytes.length>150_000||bytes.length<20||bytes.readUInt32LE(0)!==0x46546c67)
          throw Error('Invalid idle GLB: '+path);
        const json=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
        if(path===idleCupPath){
          if(!json.meshes?.length||json.animations?.length)throw Error('Expected static Blender cup');
        }else if(json.animations?.length!==1||json.meshes?.length||
          json.animations[0].channels.some(channel=>channel.target.path!=='rotation')){
          throw Error('Expected one rotation-only Mixamo action: '+path);
        }
        const sha=digest(bytes);
        modelHashes[idleAnims[path]=path+'?v='+sha.slice(0,12)]=sha;
      }
      const callMocap={};
      for(const path of mocapPaths.filter(file=>!disabledCompanionAsset(file))){
        const bytes=await readFile(resolve(out,path));
        if(bytes.length>150_000||bytes.length<20||bytes.readUInt32LE(0)!==0x46546c67)throw Error('Invalid motion clip: '+path);
        const gltf=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
        if(gltf.meshes?.length||gltf.animations?.length!==1||
          gltf.animations[0].channels.some(channel=>channel.target.path!=='rotation'))throw Error('Expected rotation-only motion: '+path);
        const sha=digest(bytes);
        modelHashes[callMocap[path]=path+'?v='+sha.slice(0,12)]=sha;
      }
      const callModels={},rocketboxModels={},rocketboxHashes={};
      for(const sex of companionGenders){
        const file='avatars/'+(sex==='male'?'marko':'mira')+'.glb', path=resolve(out,file);
        await compactTalkingHead(path);
        const sha=digest(await readFile(path));
        callModels[sex]=file+'?v='+sha.slice(0,12);
        modelHashes[callModels[sex]]=sha;
        const rb=file.replace(/\.glb$/,'-rb.glb');
        const rbBytes=await readFile(resolve(out,rb));
        if(rbBytes.length<20||rbBytes.length>6_000_000||rbBytes.readUInt32LE(0)!==0x46546c67||rbBytes.readUInt32LE(8)!==rbBytes.length)throw Error('Invalid Rocketbox GLB: '+rb);
        const rbData=JSON.parse(rbBytes.subarray(20,20+rbBytes.readUInt32LE(12)).toString());
        if(!['EXT_meshopt_compression','KHR_texture_basisu'].every(name=>rbData.extensionsRequired?.includes(name))||
            !rbData.images?.length||rbData.images.some(image=>image.mimeType!=='image/ktx2'||image.uri||!Number.isInteger(image.bufferView)))
          throw Error('Rocketbox must use meshopt and embedded KTX2 for offline use: '+rb);
        const rbHash=digest(rbBytes);
        modelHashes[rocketboxModels[sex]=rb+'?v='+rbHash.slice(0,12)]=rbHash;
        rocketboxHashes[rocketboxModels[sex]]=rbHash;
      }
      // Separate hairstyles are cacheable on demand and never preloaded.
      const callHair={};
      for(const {path} of companionGenders.flatMap(gender=>callHairstyles[gender])){
        const bytes=await readFile(resolve(out,path));
        if(bytes.length>400_000||bytes.readUInt32LE(0)!==0x46546c67)throw Error('Invalid call hairstyle: '+path);
        const sha=digest(bytes);
        modelHashes[callHair[path]=path+'?v='+sha.slice(0,12)]=sha;
      }
      // Only authored combinations are advertised; every other mix uses the base portrait.
      const wardrobePosters={};
      const folder='avatars/wardrobe/start/';
      const items=await readdir(resolve(out,folder)).catch(error=>{
        if(error.code==='ENOENT')return [];
        throw error;
      });
      for(const name of items){
        const match=/^(mira|marko)-([a-z]+)-([a-z-]+)\.webp$/.exec(name);
        if(!match)continue;
        const [,cast,top,style]=match, gender=cast==='mira'?'female':'male';
        if(!Object.hasOwn(availableCallTops[gender],top)||!callHairstyles[gender].some(h=>h.id===style))
          throw Error('Invalid wardrobe poster combination: '+name);
        const file=folder+name,bytes=await readFile(resolve(out,file));
        const meta=await sharp(bytes).metadata();
        if(meta.format!=='webp'||meta.width!==390||meta.height!==844||bytes.length>100_000)
          throw Error('Invalid wardrobe poster format: '+name);
        const sha=digest(bytes),url=file+'?v='+sha.slice(0,12);
        modelHashes[url]=sha;
        wardrobePosters[[gender,top,style].join(':')]=url;
      }
      const minimalModels = []; // Cache only the selected variant/cast, not four heavy files.
      const avatars=Object.fromEntries(Object.entries(m.characters).map(([id,spec])=>[id,{
        base:modelUrl(spec.file),
        hair:Object.fromEntries(Object.entries(spec.hairStyles).filter(([,h])=>h.file).map(([key,h])=>[key,modelUrl(h.file)])),
        outfits:Object.fromEntries(Object.entries(spec.outfits).map(([key,o])=>[key,modelUrl(o.file)])),
        default:spec.default
      }]));
      const buildAssets = (await readdir(resolve(out, 'assets'), {recursive:true,withFileTypes:true}))
        .filter(entry => entry.isFile())
        .map(entry => (entry.parentPath ?? entry.path).slice(out.length + 1).replaceAll('\\','/') + '/' + entry.name);
      const brainModel=await buildOptionalBrain(out,buildAssets);
      if(buildAssets.some(path=>/^assets\/ort-wasm-simd-threaded[.-].*\.wasm$/.test(path)))
        throw Error('Optional Gemma WASM must not enter the PWA shell');
      const cachedAssets=buildAssets.filter(path=>!/^assets\/draco_/.test(path)&&!Object.values(brainModel??{}).some(model=>Object.hasOwn(model.runtimeAssets,path)));
      // Serve a deterministic wire-compressed Basis binary even on static
      // hosts that don't negotiate compression for application/wasm.
      const basisBinary=cachedAssets.find(path=>/^assets\/basis_transcoder-.*\.wasm$/.test(path));
      if(basisBinary){
        const file=resolve(out,basisBinary);
        await writeFile(file+'.gz',gzipSync(await readFile(file),{level:9}));
        cachedAssets.push(basisBinary+'.gz');
      }
      // Optional, large voice files are fetched on demand, never a condition
      // for installing the PWA shell or opening a call.
      await rm(resolve(out,'voice/uk_UA-ukrainian_tts-medium.onnx'),{force:true}); // FP32 is for maintaining the Q8 asset, not Pages.
      const voiceFiles=(await readdir(resolve(out,'voice')).catch(error=>{
        if(error.code==='ENOENT')return [];
        throw error;
      })).sort().filter(name=>/^(?:greeting-(?:female|male)-(?:day|night|aha|understand|bye|hello|photo|mira-farewell|marko-farewell)\.wav|ack-(?:female|male)-(?:mm|aha|understand|interesting|hear|listening|yes|okay)\.wav|ort-wasm-simd-threaded\.(?:mjs|wasm)|uk_UA-ukrainian_tts-medium(?:-q8\.onnx|\.onnx\.json))$/.test(name));
      const voiceAssets=Object.fromEntries(await Promise.all(voiceFiles.map(async name=>{
        const file='voice/'+name;
        return [file,digest(await readFile(resolve(out,file)))];
      })));
      const voiceId=digest(Buffer.from(JSON.stringify(voiceAssets))).slice(0,20);

      // Meshopt's WASM is bundled into avatar-engine; Three's separate local
      // Basis wrapper/WASM must both be in the installation cache as well.
      for(const ext of ['js','wasm']){
        if(!cachedAssets.some(path=>/^assets\/basis_transcoder-/.test(path)&&path.endsWith('.'+ext)))
          throw Error('Missing local Basis decoder in PWA cache: '+ext);
      }
      const modules=buildAssets.filter(path=>/^assets\/(index|main|TalkingHeadScene|avatar-engine|speech-level)-.*\.js$/.test(path));
      const styles=buildAssets.filter(path=>/^assets\/(main|TalkingHeadScene)-.*\.css$/.test(path));
      html=Buffer.from(html.toString().replace('</head>',[
        '<script id="boot-posters" type="application/json">'+JSON.stringify(posters)+'</script>',
        '<script id="boot-plan" type="application/json">'+JSON.stringify({modules,styles,avatars,manifestUrl,callModels,rocketboxModels,callBackdrops,callHandheldRooms,callHandheldMotion,callTops,callHair,callPosters,rocketboxTopTextures,idleAnims,callMocap,voiceId})+'</script>',
        '</head>'
      ].join('')));
      await writeFile(htmlPath,html);
      const release = {
        id: digest(Buffer.concat([html, manifest, Buffer.from(worker), Buffer.from(artHashes.join('')), Buffer.from(voiceId),Buffer.from(JSON.stringify(brainModel))])).slice(0,20),
        shellHash: digest(html),
        manifestHash: digest(manifest), manifestUrl,
        markoEnabled, minimalModels, modelHashes, voiceAssets, voiceId, brainModel, buildAssets:cachedAssets, avatars, callModels, rocketboxModels, rocketboxHashes, handheldRoomHashes, callPosters, rocketboxTopTextures
      };
      await writeFile(workerPath, worker.replace('/* RELEASE */ null', JSON.stringify(release)));
    }
  };
}
// The opt-in surface has its own entry, service worker and cache scope.
// Build it for production without putting a single media asset in the 3D shell.
function buildVideoMode(){
  let config;
  return {name:'tykho-video-mode',apply:'build',configResolved(value){config=value;},
    async closeBundle(){
      if(config.mode!=='production')return;
      const script=resolve(config.root,'scripts/build-video-mode.mjs');
      const target=resolve(config.root,config.build.outDir,'video-mode');
      await promisify(execFile)(process.execPath,[script,target],{cwd:config.root,maxBuffer:2_000_000});
    }};
}
// Add renderer switches at build time without forking TalkingHead's
// animation, cameras, audio, or viseme implementation.
function talkingHeadRendererOptions(){
  const target='new THREE.WebGLRenderer({ antialias: true, alpha: true })';
  const environment=/const pmremGenerator = new THREE\.PMREMGenerator\( this\.renderer \);[\s\S]*?this\.scene\.environment = pmremGenerator\.fromScene\( new RoomEnvironment\(\) \)\.texture;/;
  return {name:'talkinghead-renderer-options',enforce:'pre',transform(code,id){
    if(!id.replaceAll('\\','/').includes('/@met4citizen/talkinghead/modules/talkinghead.mjs'))return;
    if(!code.includes(target)||!environment.test(code)||!code.includes('await loader.loadAsync( avatar.url, onprogress )'))throw Error('TalkingHead renderer options need review after dependency upgrade');
    const audioStart="source.start( this.audioCtx.currentTime + delay/1000);";
    if(!code.includes(audioStart))throw Error('TalkingHead audio-clock hook needs review after dependency upgrade');
    return {code:code.replace(audioStart,
        "const callAudioAt=this.audioCtx.currentTime+(delay+(this.callAudioLeadMs||0))/1000; this.callAudioLeadMs=0; source.start(callAudioAt); this.onCallAudioStart?.(audio,callAudioAt);")
      .replace(target,"new THREE.WebGLRenderer({ antialias: this.opt.modelAntialias !== false, alpha: this.opt.modelAlpha !== false, powerPreference: 'high-performance' })")
      .replace('await loader.loadAsync( avatar.url, onprogress )',
        "avatar.gltf ?? await loader.loadAsync(avatar.url, onprogress)")
      .replace(environment,block=>"if (this.opt.modelEnvironment !== false) { "+block+" pmremGenerator.dispose(); }"),map:null};
  }};
}
// The public JSON is authoritative; embed it to avoid a call-start request.
const roomLighting=Object.fromEntries(Object.entries(JSON.parse(readFileSync(new URL('./public/backgrounds/lighting.json',import.meta.url),'utf8'))).filter(([name])=>!disabledCompanionAsset(name)));
export default defineConfig({base:'./',define:{__CALL_BACKGROUND_LIGHTING__:JSON.stringify(roomLighting)},plugins:[{name:'tykho-roster-content',enforce:'pre',load(id){
  if(!markoEnabled&&id.endsWith('/local-dialog/marko.json'))return '{}';
}},talkingHeadRendererOptions(),react(),offlineRelease(),buildVideoMode()],
  worker:{format:'es',rollupOptions:{output:{inlineDynamicImports:true,assetFileNames(asset){
    // ORT embeds a fallback URL to this same binary. Reuse its lazy runtime
    // path instead of quietly adding a second 21 MB file to the PWA shell.
    return (asset.names??[asset.name]).some(name=>brainOrtFiles.includes(name))
      ?'brain-runtime/[name][extname]':'assets/[name]-[hash][extname]';
  }}}},

  // Dev must use the same GLTF injection as production instead of Vite's cached upstream loader.
  optimizeDeps:{exclude:['@met4citizen/talkinghead']},server:{host:'0.0.0.0'},build:{chunkSizeWarningLimit:1100,rollupOptions:{output:{manualChunks(id){
  if(/\/node_modules\/(three|@met4citizen\/talkinghead)\//.test(id))return 'avatar-engine';
}}}}});
