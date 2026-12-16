import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {splitRuntimeGrooms} from './scripts/split-runtime-grooms.mjs';
import {startupPreloads} from './scripts/startup-preloads.mjs';

function offlineRelease() {
  let out;
  return {
    name: 'tykho-offline-release',
    apply: 'build',
    configResolved(config) { out = resolve(config.root, config.build.outDir); },
    async closeBundle() {
      const digest = data => createHash('sha256').update(data).digest('hex');
      const htmlPath=resolve(out,'index.html');
      let html=await readFile(htmlPath);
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
      const defaultCharacter = m.characters.woman;
      const preload=['models/manifest.json?v=24',modelUrl(defaultCharacter.file),
        modelUrl(defaultCharacter.outfits[defaultCharacter.default.outfit].file)];
      html=Buffer.from(html.toString().replace('</head>',startupPreloads(preload)+'</head>'));
      await writeFile(htmlPath,html);
      const call=m.call
      const minimalModels = call?[call.roomPlate,call.grain].filter(Boolean).map(modelUrl):[]
      const avatars=Object.fromEntries(Object.entries(m.characters).map(([id,spec])=>[id,{
        base:modelUrl(spec.file),
        hair:Object.fromEntries(Object.entries(spec.hairStyles).filter(([,h])=>h.file).map(([key,h])=>[key,modelUrl(h.file)])),
        outfits:Object.fromEntries(Object.entries(spec.outfits).map(([key,o])=>[key,modelUrl(o.file)])),
        default:spec.default
      }]));
      const buildAssets = (await readdir(resolve(out, 'assets'), {recursive:true,withFileTypes:true}))
        .filter(entry => entry.isFile())
        .map(entry => (entry.parentPath ?? entry.path).slice(out.length + 1).replaceAll('\\','/') + '/' + entry.name);
      const release = {
        id: digest(Buffer.concat([html, manifest, Buffer.from(worker)])).slice(0,20),
        shellHash: digest(html),
        manifestHash: digest(manifest),
        minimalModels, modelHashes, buildAssets, avatars,
        customFace:m.customization?.faceFile?modelUrl(m.customization.faceFile):null,
        maleAgeTexture:m.customization?.maleAgeTexture?modelUrl(m.customization.maleAgeTexture):null,
        pet:m.pet?.file?modelUrl(m.pet.file):null,
        call:m.call?{portraitOutfit:m.call.portraitOutfit,shared:[m.call.motion,m.call.visemes,m.call.roomPlate,m.call.grain].filter(Boolean).map(modelUrl),
          expressions:Object.fromEntries(Object.entries(m.call.expressions).map(([k,f])=>[k,modelUrl(f)])),
          details:Object.fromEntries(Object.entries(m.call.faceAtlas).map(([k,f])=>[k,modelUrl(f)])),
          surfaces:Object.fromEntries(Object.entries(m.call.surface??{}).map(([k,f])=>[k,modelUrl(f)])),
          browFibres:m.call.browFibres?modelUrl(m.call.browFibres):null}:null,
        roomStyles:Object.fromEntries(Object.entries(m.roomDesign?.styles??{}).map(([id,file])=>[id,modelUrl(file)])),
        roomDecor:Object.fromEntries(Object.entries(m.roomDesign?.decor??{}).map(([id,spec])=>[id,modelUrl(spec.file)]))
      };
      await writeFile(workerPath, worker.replace('/* RELEASE */ null', JSON.stringify(release)));
    }
  };
}
export default defineConfig({base:'./',plugins:[react(),offlineRelease()],server:{host:'0.0.0.0'},build:{chunkSizeWarningLimit:1100}});
