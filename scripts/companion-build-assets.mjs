import {copyFile,mkdir,readdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join,relative} from 'node:path';
import {MARKO_ENABLED,isCompanionEnabled} from '../shared/companion-roster.mjs';

// The old room renderer calls the same character "man", and cached vocals
// call him "male"; neither old asset path includes the current cast ID.
const maleModel=/(?:^|\/)models\/(?:man(?:[.-]|$)|hair-man(?:[.-]|$)|outfit-man-|call-(?:face|surface)-man-)/i;
const markoFile=/(?:^|[\/-])marko(?=[\/.@-]|$)/i;
const maleVoice=/(?:^|\/)voice\/(?:ack|greeting)-male-/i;
export const castIds=Object.freeze(['mira','marko'].filter(isCompanionEnabled));
export const castGenders=Object.freeze(castIds.map(id=>id==='mira'?'female':'male'));
export const authoredPortraitIds=Object.freeze(['mira','marko'].flatMap(id=>[1,2,3].map(n=>id+'-'+n)));

export function isMarkoAsset(path){
  const name=String(path).replaceAll('\\','/').replace(/^\.\//,'').split(/[?#]/,1)[0].replace(/^\//,'');
  return markoFile.test(name)||maleModel.test(name)||maleVoice.test(name);
}
export const shouldShipAsset=path=>MARKO_ENABLED||!isMarkoAsset(path);

export function filterModelManifest(manifest, markoEnabled=MARKO_ENABLED){
  if(markoEnabled)return manifest;
  const {man,...characters}=manifest.characters;
  const files=Object.fromEntries(Object.entries(manifest.files).filter(([file])=>!isMarkoAsset('models/'+file)));
  const call=Object.fromEntries(Object.entries(manifest.call??{}).map(([key,value])=>{
    if(!value||Array.isArray(value)||typeof value!=='object'||!Object.hasOwn(value,'man'))return [key,value];
    const {man,...shared}=value;
    return [key,shared];
  }));
  return {...manifest,characters,files,...(manifest.call?{call}:{})};
}

export const filterLighting=lighting=>Object.fromEntries(Object.entries(lighting).filter(([id])=>shouldShipAsset(id)));

async function copyPublicTree(from,to,source){
  await mkdir(to,{recursive:true});
  for(const entry of await readdir(from,{withFileTypes:true})){
    const src=join(from,entry.name),dst=join(to,entry.name);
    const file=relative(source,src).replaceAll('\\','/');
    if(!shouldShipAsset(file))continue;
    if(entry.isDirectory())await copyPublicTree(src,dst,source);
    else if(entry.isFile()){
      if(file==='models/manifest.json'||file==='backgrounds/lighting.json'){
        const data=JSON.parse(await readFile(src,'utf8'));
        const shipped=file.startsWith('models/')?filterModelManifest(data):filterLighting(data);
        await writeFile(dst,JSON.stringify(shipped,null,2)+'\n');
      }else await copyFile(src,dst);
    }else throw Error('Unsupported public asset entry: '+file);
  }
}
export const copyShippedPublic=(source,destination)=>copyPublicTree(source,destination,source);

// Run after final assembly too: a hardcoded staging path or restored artifact
// must not silently ship excluded media, irrespective of how it was copied.
export async function assertShippedCompanionAssets(dir){
  if(MARKO_ENABLED)return;
  async function visit(path){
    for(const entry of await readdir(path,{withFileTypes:true})){
      const child=join(path,entry.name),file=relative(dir,child).replaceAll('\\','/');
      if(isMarkoAsset(file))throw Error('Disabled Marko asset in release: '+file);
      if(entry.isDirectory())await visit(child);
    }
  }
  await visit(dir);
}

export async function writeMiraPreviewRedirect(out){
  const file=join(out,'preview/neural/index.html');
  await mkdir(dirname(file),{recursive:true});
  await writeFile(file,`<!doctype html>
<html lang="uk"><meta charset="utf-8"><title>Тихо вдома · Міра</title>
<meta http-equiv="refresh" content="0;url=../../video-mode/">
<a href="../../video-mode/">Відкрити відеодзвінок з Мірою</a>
</html>
`);
  // Replace the historical worker at its original URL. Otherwise old
  // standalone installs could continue opening the pinned mixed-cast shell.
  await writeFile(join(dirname(file),'offline.js'),`const path=new URL('./',self.location.href).pathname;
const oldKeys=['tykho-preview:shell:'+path+':','tykho-preview:voice-v3:'+path,'tykho-preview:neural-media-graded-r5:'+path];
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(oldKeys[0])||oldKeys.slice(1).includes(key))await caches.delete(key);
  await self.clients.claim();
})()));
`);
}
