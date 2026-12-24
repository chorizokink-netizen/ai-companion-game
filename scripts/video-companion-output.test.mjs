import {ACTIVE_HEROINE,knownPortraitIds} from '../shared/heroine-config.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {MARKO_ENABLED} from '../shared/companions.mjs';
import {assertVideoCompanionsClean,copyEnabledSharedVideoAssets,reuseLegacyVideoCompanions,videoCompanionIds,videoCompanionSourceIds} from './video-companion-output.mjs';

test('reusing a six-companion media tree emits only enabled portraits and revisions',async t=>{
 const root=await mkdtemp(join(tmpdir(),'video-companion-output-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const source=join(root,'source'),output=join(root,'output');
 for(const id of knownPortraitIds){
   for(const version of [1,2,4]){
     const dir=join(source,'media-r5','neural-packs','v'+version,id);
     await mkdir(dir,{recursive:true});
     await writeFile(join(dir,'manifest.json'),id);
   }
   await mkdir(join(source,'portraits'),{recursive:true});
   await writeFile(join(source,'portraits',id+'.webp'),id);
 }
 await reuseLegacyVideoCompanions(source,output);
 await assertVideoCompanionsClean(output);
 for(const id of knownPortraitIds){
   const poster=readFile(join(output,'portraits',id+'.webp'),'utf8');
   if(videoCompanionIds.includes(id))assert.equal(await poster,id);
   else await assert.rejects(poster,error=>error.code==='ENOENT');
 }
 if(!MARKO_ENABLED){
   const stale=join(output,'media-r5','neural-packs','v4','marko-3');
   await mkdir(stale,{recursive:true});
   await writeFile(join(stale,'manifest.json'),'old stale file');
   await assert.rejects(assertVideoCompanionsClean(output),/Disabled companion artwork/);
   assert.equal(await readFile(join(stale,'manifest.json'),'utf8'),'old stale file');
 }
});

test('public voice and photos do not reintroduce disabled assets into the nested shell',async t=>{
 const root=await mkdtemp(join(tmpdir(),'video-shared-assets-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const source=join(root,'source'),output=join(root,'output');
 const keep=['voice/greeting-female-day.wav','voice/ack-female-yes.wav','voice/uk_UA-ukrainian_tts-medium-q8.onnx','photos/book.webp','photos/'+ACTIVE_HEROINE.id+'.webp'];
 const disabled=['voice/greeting-male-day.wav','voice/ack-male-yes.wav','photos/marko-1.webp','photos/mira-1.webp','photos/mira-3.webp','photos/male/living-room.webp'];
 const oversized='voice/uk_UA-ukrainian_tts-medium.onnx';
 for(const file of [...keep,...disabled,oversized]){
   const target=join(source,file);
   await mkdir(join(target,'..'),{recursive:true});
   await writeFile(target,file);
 }
 await copyEnabledSharedVideoAssets(source,output,{exclude:file=>file===oversized});
 await assertVideoCompanionsClean(output);
 for(const file of keep)assert.equal(await readFile(join(output,file),'utf8'),file);
 for(const file of disabled){
   if(MARKO_ENABLED)assert.equal(await readFile(join(output,file),'utf8'),file);
   else await assert.rejects(readFile(join(output,file)),error=>error.code==='ENOENT');
 }
 await assert.rejects(readFile(join(output,oversized)),error=>error.code==='ENOENT');
});
