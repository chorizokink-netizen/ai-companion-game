import {ACTIVE_HEROINE} from '../shared/heroine-config.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {MARKO_ENABLED} from '../shared/companions.mjs';
import {assertEnabledBuildAssets,copyEnabledPublicAssets,enabledModelManifest} from './companion-assets.mjs';

test('disabled media is not copied, and tracked input is never pruned',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'companions-assets-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const source=join(dir,'input'), out=join(dir,'output');
 for(const name of ['models/man.glb','models/woman.glb','nested/marko-1/speech.mp4','voice/greeting-male-day.wav','nested/mira-1/speech.mp4','nested/'+ACTIVE_HEROINE.id+'/speech.mp4','voice/piper-shared.wasm']){
   const path=join(source,name); await mkdir(path.replace(/\/[^/]+$/,''),{recursive:true}); await writeFile(path,name);
 }
 await copyEnabledPublicAssets(source,out);
 await assertEnabledBuildAssets(out);
 assert.equal(await readFile(join(out,'nested/'+ACTIVE_HEROINE.id+'/speech.mp4'),'utf8'),'nested/'+ACTIVE_HEROINE.id+'/speech.mp4');
 await assert.rejects(readFile(join(out,'nested/mira-1/speech.mp4')), {code:'ENOENT'});
 assert.equal(await readFile(join(source,'nested/mira-1/speech.mp4'),'utf8'),'nested/mira-1/speech.mp4');
 assert.equal(await readFile(join(source,'nested/marko-1/speech.mp4'),'utf8'),'nested/marko-1/speech.mp4');
 if(!MARKO_ENABLED){
   await assert.rejects(readFile(join(out,'models/man.glb')), {code:'ENOENT'});
   await assert.rejects(readFile(join(out,'voice/greeting-male-day.wav')), {code:'ENOENT'});
   await writeFile(join(out,'models/man.glb'),'stale');
   await assert.rejects(assertEnabledBuildAssets(out),/Disabled companion assets/);
 }
});

test('generated manifest has no references to disabled man models, atlas or surface',()=>{
 const input={characters:{man:{file:'man.glb'},woman:{file:'woman.glb'}},files:{'man.glb':1,'woman.glb':2,'common.glb':3},call:{faceAtlas:{man:'atlas-man.webp',woman:'atlas-woman.webp'},surface:{man:'surface-man.json',woman:'surface-woman.json'}}};
 const next=enabledModelManifest(input);
 assert.deepEqual(Object.keys(next.characters),MARKO_ENABLED?['man','woman']:['woman']);
 assert.equal(Object.hasOwn(next.files,'man.glb'),MARKO_ENABLED);
 assert.equal(Object.hasOwn(next.call.faceAtlas,'man'),MARKO_ENABLED);
 assert.equal(Object.hasOwn(next.call.surface,'man'),MARKO_ENABLED);
 assert.equal(input.call.faceAtlas.man,'atlas-man.webp');
});

test('retired preview clears only its old cache scope and keeps existing links usable', async t=>{
 if(MARKO_ENABLED)return;
 const {runInNewContext}=await import('node:vm');
 const {retireStandalonePreview}=await import('./companion-pages.mjs');
 const dir=await mkdtemp(join(tmpdir(),'companions-preview-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 await retireStandalonePreview(dir);
 const source=await readFile(join(dir,'preview/neural/offline.js'),'utf8');
 assert.match(await readFile(join(dir,'preview/neural/index.html'),'utf8'), /href="\.\.\/\.\.\/"/);
 const root='/game/preview/neural/', events={}, deleted=[];
 const names=[`tykho-preview:shell:${root}:old`, `tykho-preview:neural-media-graded-r2:${root}`, `tykho-preview:voice-v3:${root}`, 'tykho-preview:voice-v3:/other/preview/neural/', 'tykho-voice:/game/:live'];
 const self={location:{href:'https://test.example'+root+'offline.js'}, addEventListener:(name,fn)=>events[name]=fn, clients:{claim:async()=>{}},skipWaiting:async()=>{}};
 runInNewContext(source,{URL,Response,self,caches:{keys:async()=>names,delete:async key=>deleted.push(key)}});
 let result;
 events.activate({waitUntil:value=>result=value}); await result;
 assert.deepEqual(deleted,names.slice(0,3));
 events.fetch({request:{url:self.location.href,mode:'navigate'},respondWith:value=>result=value});
 assert.equal((await result).headers.get('location'),'https://test.example/game/');
});
