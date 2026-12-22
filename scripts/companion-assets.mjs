import {copyFile, mkdir, readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {MARKO_ENABLED, isDisabledCompanionAsset} from '../shared/companions.mjs';

// Called on a generated output directory, never on a tracked input tree.
export async function copyEnabledPublicAssets(source, output, folder='') {
  const entries = await readdir(resolve(source, folder), {withFileTypes:true});
  await mkdir(resolve(output, folder), {recursive:true});
  for(const entry of entries){
    const path = folder ? folder+'/'+entry.name : entry.name;
    if(isDisabledCompanionAsset(path))continue;
    if(entry.isDirectory())await copyEnabledPublicAssets(source,output,path);
    else if(entry.isFile())await copyFile(resolve(source,path),resolve(output,path));
    else throw Error('Unsupported public asset entry: '+path);
  }
}

export function enabledModelManifest(manifest) {
  if(MARKO_ENABLED)return manifest;
  const enabled=Object.fromEntries(Object.entries(manifest.characters).filter(([id])=>!isDisabledCompanionAsset(id)));
  const files=Object.fromEntries(Object.entries(manifest.files).filter(([name])=>!isDisabledCompanionAsset(name)));
  const call={...manifest.call};
  for(const key of ['faceAtlas','surface']){
    if(call[key])call[key]=Object.fromEntries(Object.entries(call[key]).filter(([id,file])=>!isDisabledCompanionAsset(id)&&!isDisabledCompanionAsset(file)));
  }
  return {...manifest, characters:enabled, files, call};
}

export async function assertEnabledBuildAssets(output) {
  if(MARKO_ENABLED)return;
  // Walk relative to dist, so the caller's own directory name is irrelevant.
  const bad=[];
  async function visit(folder){
    for(const entry of await readdir(resolve(output,folder),{withFileTypes:true})){
      const path=folder?folder+'/'+entry.name:entry.name;
      if(isDisabledCompanionAsset(path))bad.push(path);
      else if(entry.isDirectory())await visit(path);
    }
  }
  await visit('');
  if(bad.length)throw Error('Disabled companion assets leaked into the build: '+bad.slice(0,12).join(', '));
}
