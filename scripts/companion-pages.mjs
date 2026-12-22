import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MARKO_ENABLED} from '../shared/companions.mjs';
import {assertEnabledBuildAssets} from './companion-assets.mjs';

// The historical standalone preview is pinned to source that still ships
// Marko. Keep its saved links useful without copying any part of that build.
export async function retireStandalonePreview(output) {
  if(MARKO_ENABLED)return;
  const path=resolve(output,'preview/neural');
  await mkdir(path,{recursive:true});
  await writeFile(resolve(path,'index.html'),'<!doctype html><html lang="uk"><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=../../"><title>Тихо вдома</title><a href="../../">Відкрити дзвінок з Мірою</a></html>\n');
  // Use the identical script URL and scope so returning clients don't keep
  // the old standalone shell or its disabled portrait media indefinitely.
  await writeFile(resolve(path,'offline.js'),`const root=new URL('./',self.location.href);
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const name of await caches.keys())if(name.startsWith('tykho-preview:shell:'+root.pathname+':')||
  (name.startsWith('tykho-preview:')&&name.endsWith(':'+root.pathname)))await caches.delete(name);
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(url.origin!==root.origin||!url.pathname.startsWith(root.pathname))return;
 if(event.request.mode==='navigate')event.respondWith(Response.redirect(new URL('../../',root).href,302));
});
`);
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [action,destination='dist']=process.argv.slice(2);
 if(action==='prepare')await retireStandalonePreview(destination);
 else if(action==='verify')await assertEnabledBuildAssets(destination);
 else throw Error('Use prepare or verify with an output directory');
}
