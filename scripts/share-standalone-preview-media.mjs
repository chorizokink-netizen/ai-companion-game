import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {copyFile,readdir,readFile,rm,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

// Keep the original URL as the standalone preview's CacheStorage key. Only
// its network request points at the identical, existing Video-mode file.
const networkFetch="  r=await fetch(url,{credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(6000)});";
export function routePinnedMedia(source){
 assert.equal(source.split(networkFetch).length,2,'Pinned preview asset fetch changed');
 assert(source.includes("const mediaBase=new URL('./media-r2/',base);"),'Pinned preview media base changed');
 return source.replace(networkFetch,`  const asset=new URL(url,base);
  const shared=asset.origin===base.origin&&asset.pathname.startsWith(mediaBase.pathname)
    ? new URL('../../video-mode/media-r5/'+asset.pathname.slice(mediaBase.pathname.length),base)
    : asset;
  r=await fetch(shared.href,{credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(6000)});`);
}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
async function files(dir){
 const names=[];
 for(const ent of await readdir(dir,{withFileTypes:true})){
  assert(ent.isDirectory()||ent.isFile(),'Unexpected standalone media entry: '+ent.name);
  if(ent.isFile())names.push(ent.name);
  else for(const child of await files(join(dir,ent.name)))names.push(ent.name+'/'+child);
 }
 return names.sort();
}
export async function deduplicateStandalone(dist){
 const preview=join(dist,'preview/neural');
 const duplicate=join(preview,'media-r2');
 const shared=join(dist,'video-mode/media-r5');
 const source=await readFile(join(preview,'preview.js'),'utf8');
 assert(source.includes('../../video-mode/media-r5/'),'Built preview is not routed to shared media');
 const names=await files(duplicate);
 assert(names.length&&names.every(name=>/^neural-packs\/v[12]\//.test(name)),'Unexpected standalone media bundle');
 let saved=0;
 for(const name of names){
  const [a,b]=await Promise.all([readFile(join(duplicate,name)),readFile(join(shared,name))]);
  assert.equal(a.length,b.length,'Shared media size differs: '+name);
  assert.equal(digest(a),digest(b),'Shared media content differs: '+name);
  saved+=a.length;
 }
 await rm(duplicate,{recursive:true});
 return {verifiedFiles:names.length,savedBytes:saved};
}
if(import.meta.url===pathToFileURL(process.argv[1]??'').href){
 const [action,root='dist']=process.argv.slice(2);
 if(action==='route'){
  const file=resolve(root,'preview/neural/entry.js');
  await copyFile(new URL('../shared/companion-roster.mjs',import.meta.url),resolve(root,'shared/companion-roster.mjs'));
  const entry=routePinnedMedia(await readFile(file,'utf8'));
  const buildFile=resolve(root,'scripts/build-neural-preview.mjs');
  const build=await readFile(buildFile,'utf8');
  const roster="const ids=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'];";
  assert(entry.includes(roster)&&build.includes(roster),'Pinned preview roster changed');
  const declarations="import {companionPortraits as ids} from '../../shared/companion-roster.mjs';";
  await writeFile(file,declarations+'\n'+entry.replace(roster,''));
  const voice="filter:f=>!f.endsWith(";
  assert(build.includes(voice),'Pinned voice staging changed');
  const filtered=build.replace(roster,'')
    .replace("await build({entryPoints:['preview/neural/entry.js']","await build({plugins:[disabledDialoguePlugin()],entryPoints:['preview/neural/entry.js']")
    .replace(voice,"filter:f=>!disabledCompanionAsset(basename(f))&&!f.endsWith(")
    .replace("join(output,'media-r2'),{recursive:true}","join(output,'media-r2'),{recursive:true,filter:f=>!disabledCompanionAsset(basename(f))}")
    .replace("join(output,'portraits'),{recursive:true}","join(output,'portraits'),{recursive:true,filter:f=>!disabledCompanionAsset(basename(f))}");
  await writeFile(buildFile,"import {basename} from 'node:path';\n"
    +"import {companionPortraits as ids,disabledCompanionAsset,disabledDialoguePlugin} from '../shared/companion-roster.mjs';\n"+filtered);
 }else if(action==='dedupe')console.log(JSON.stringify(await deduplicateStandalone(resolve(root))));
 else throw Error('Use route <pinned-source> or dedupe <dist>');
}
