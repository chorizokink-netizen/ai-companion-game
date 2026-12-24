import {LEGACY_PORTRAIT_IDS,knownPortraitIds} from '../shared/heroine-config.mjs';
import {cp,mkdir,readdir} from 'node:fs/promises';
import {join,relative,resolve} from 'node:path';
import {getEnabledPortraitIds,isDisabledCompanionAsset} from '../shared/companions.mjs';

export const videoCompanionSourceIds=LEGACY_PORTRAIT_IDS;
export const videoCompanionIds=Object.freeze(getEnabledPortraitIds(knownPortraitIds));

export function copyEnabledSharedVideoAssets(source,output,{exclude=()=>false}={}){
 source=resolve(source);
 return cp(source,output,{recursive:true,filter:file=>{
   const name=relative(source,file);
   return !isDisabledCompanionAsset(name)&&!exclude(name);
 }});
}

// Copy only the assets selected in this build. The reuse directory may be
// an older six-face release; never copy its whole media tree.
export async function reuseLegacyVideoCompanions(source,output){
 source=resolve(source);
 if(source===resolve(output))throw Error('Use a separate directory for legacy video reuse');
 for(const id of videoCompanionIds){
   for(const version of [1,2,4]){
     const relative=join('media-r5','neural-packs','v'+version,id);
     await mkdir(join(output,'media-r5','neural-packs','v'+version),{recursive:true});
     await cp(join(source,relative),join(output,relative),{recursive:true,filter:path=>!isDisabledCompanionAsset(path.slice(source.length))});
   }
   await mkdir(join(output,'portraits'),{recursive:true});
   await cp(join(source,'portraits',id+'.webp'),join(output,'portraits',id+'.webp'));
 }
}

// Fail closed rather than mutating source/stale directories chosen by a
// developer. Vite's normal fresh output has no disabled companion payload.
export async function assertVideoCompanionsClean(root){
 const entries=await readdir(root,{withFileTypes:true}).catch(error=>{
   if(error.code==='ENOENT')return [];
   throw error;
 });
 for(const entry of entries){
   if(isDisabledCompanionAsset(entry.name))throw Error('Disabled companion artwork in video output: '+join(root,entry.name));
   if(entry.isSymbolicLink())throw Error('Symlink in video output: '+join(root,entry.name));
   if(entry.isDirectory())await assertVideoCompanionsClean(join(root,entry.name));
 }
}
