import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {posix,resolve} from 'node:path';
import {splitRuntimeGrooms} from './scripts/split-runtime-grooms.mjs';
import {makeBootPosters} from './scripts/boot-posters.mjs';
import {compactTalkingHead} from './scripts/compact-talkinghead.mjs';


import {manifestPath as manifestUrl} from './src/model-manifest.js';

function offlineRelease() {
  let out,root;
  return {
    name: 'tykho-offline-release',
    apply: 'build',
    configResolved(config) { root=config.root;out=resolve(root,config.build.outDir); },
    async closeBundle() {
      const digest = data => createHash('sha256').update(data).digest('hex');
      const htmlPath=resolve(out,'index.html');
      let html=await readFile(htmlPath);
      const posters=await makeBootPosters(root);
      // The shell and its tiny binding code share the HTML response. The
      // main game, CSS, Three.js and all models stay off the consent path.
      const source=html.toString();
      const bootstrap=source.match(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/);
      if(!bootstrap)throw Error('Startup entry bundle missing');
      const bundle=await readFile(resolve(out,bootstrap[1]),'utf8');
      const dir=posix.dirname(bootstrap[1]);
      const code=bundle.replace(/(["'])\.\/([A-Za-z0-9_-]+\.(?:js|css))\1/g,(_,quote,file)=>quote+dir+'/'+file+quote);
      html=Buffer.from(source.replace(bootstrap[0],()=>'<script type="module">'+code+'</script>'));
      const workerPath = resolve(out, 'sw.js');
      const worker = await readFile(workerPath, 'utf8');
      const manifestPath = resolve(out, 'models/manifest.json');
      const m = JSON.parse(await readFile(manifestPath));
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
      const callModels={};
      for(const sex of ['female','male']){
        const file='avatars/'+(sex==='male'?'marko':'mira')+'.glb', path=resolve(out,file);
        await compactTalkingHead(path);
        const sha=digest(await readFile(path));
        callModels[sex]=file+'?v='+sha.slice(0,12);
        modelHashes[callModels[sex]]=sha;
      }
      const minimalModels = Object.values(callModels);
      const avatars=Object.fromEntries(Object.entries(m.characters).map(([id,spec])=>[id,{
        base:modelUrl(spec.file),
        hair:Object.fromEntries(Object.entries(spec.hairStyles).filter(([,h])=>h.file).map(([key,h])=>[key,modelUrl(h.file)])),
        outfits:Object.fromEntries(Object.entries(spec.outfits).map(([key,o])=>[key,modelUrl(o.file)])),
        default:spec.default
      }]));
      const buildAssets = (await readdir(resolve(out, 'assets'), {recursive:true,withFileTypes:true}))
        .filter(entry => entry.isFile())
        .map(entry => (entry.parentPath ?? entry.path).slice(out.length + 1).replaceAll('\\','/') + '/' + entry.name);
      const cachedAssets=buildAssets.filter(path=>!/^assets\/draco_/.test(path));
      const modules=buildAssets.filter(path=>/^assets\/(index|main|TalkingHeadScene|avatar-engine|speech-level)-.*\.js$/.test(path));
      const styles=buildAssets.filter(path=>/^assets\/(main|TalkingHeadScene)-.*\.css$/.test(path));
      html=Buffer.from(html.toString().replace('</head>',[
        '<script id="boot-posters" type="application/json">'+JSON.stringify(posters)+'</script>',
        '<script id="boot-plan" type="application/json">'+JSON.stringify({modules,styles,avatars,manifestUrl,callModels})+'</script>',
        '</head>'
      ].join('')));
      await writeFile(htmlPath,html);
      const release = {
        id: digest(Buffer.concat([html, manifest, Buffer.from(worker)])).slice(0,20),
        shellHash: digest(html),
        manifestHash: digest(manifest), manifestUrl,
        minimalModels, modelHashes, buildAssets:cachedAssets, avatars, callModels
      };
      await writeFile(workerPath, worker.replace('/* RELEASE */ null', JSON.stringify(release)));
    }
  };
}
// Add renderer switches at build time without forking TalkingHead's
// animation, cameras, audio, or viseme implementation.
function talkingHeadRendererOptions(){
  const fbx="import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';";
  const draco="import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';";
  const target='new THREE.WebGLRenderer({ antialias: true, alpha: true })';
  const environment=/const pmremGenerator = new THREE\.PMREMGenerator\( this\.renderer \);[\s\S]*?this\.scene\.environment = pmremGenerator\.fromScene\( new RoomEnvironment\(\) \)\.texture;/;
  return {name:'talkinghead-renderer-options',enforce:'pre',transform(code,id){
    if(!id.replaceAll('\\','/').includes('/@met4citizen/talkinghead/modules/talkinghead.mjs'))return;
    if(!code.includes(target)||!code.includes(fbx)||!code.includes(draco)||!environment.test(code)||!code.includes('await loader.loadAsync( avatar.url, onprogress )'))throw Error('TalkingHead renderer options need review after dependency upgrade');
    return {code:code.replace(fbx,'').replace(draco,'')
      .replaceAll('const loader = new FBXLoader();', "const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js'); const loader = new FBXLoader();")
      .replace('const dracoLoader = new DRACOLoader();', "const { DRACOLoader } = await import('three/addons/loaders/DRACOLoader.js'); const dracoLoader = new DRACOLoader();")
      .replace(target,"new THREE.WebGLRenderer({ antialias: this.opt.modelAntialias !== false, alpha: this.opt.modelAlpha !== false, powerPreference: 'high-performance' })")
      .replace('await loader.loadAsync( avatar.url, onprogress )',
        "await (avatar.buffer ? loader.parseAsync(avatar.buffer, new URL('.', new URL(avatar.url, document.baseURI)).href) : loader.loadAsync(avatar.url, onprogress))")
      .replace(environment,block=>"if (this.opt.modelEnvironment !== false) { "+block+" pmremGenerator.dispose(); }"),map:null};
  }};
}
export default defineConfig({base:'./',plugins:[talkingHeadRendererOptions(),react(),offlineRelease()],server:{host:'0.0.0.0'},build:{chunkSizeWarningLimit:1100,rollupOptions:{output:{manualChunks(id){
  if(/\/(FBXLoader|DRACOLoader)\.js$/.test(id))return;
  if(/\/node_modules\/(three|@met4citizen\/talkinghead)\//.test(id))return 'avatar-engine';
}}}}});
