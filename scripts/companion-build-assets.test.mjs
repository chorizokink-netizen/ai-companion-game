import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {MARKO_ENABLED} from '../shared/companion-roster.mjs';
import {assertShippedCompanionAssets,copyShippedPublic,filterModelManifest,isMarkoAsset} from './companion-build-assets.mjs';

const disabled=['avatars/marko-rb.glb','models/man.glb','models/hair-man.glb','models/outfit-man-hoodie.glb',
  'models/call-surface-man-v25.json','models/call-face-man-v24.webp','voice/ack-male-yes.wav',
  'video-mode/voice/greeting-male-day.wav','video-mode/media-r5/neural-packs/v4/marko-3/state-listen.mp4',
  'video-mode/selfies-v5/marko-2/day-window.jpg','assets/call-decline-marko-aBc123.wav'];
const shared=['avatars/mira-rb.glb','models/woman.glb','models/call-face-woman-v24.webp',
  'models/activities/call-motion-v24.glb','voice/uk_UA-ukrainian_tts-medium-q8.onnx','voice/ack-female-yes.wav'];

test('old male aliases are classified without filtering female models or shared voice',()=>{
  assert(disabled.every(isMarkoAsset));
  assert(shared.every(file=>!isMarkoAsset(file)));
});

test('filter manifest preserves the original and common animation/voice dependencies',()=>{
  const files=Object.fromEntries([...disabled,...shared].filter(x=>x.startsWith('models/')).map(x=>[x.slice(7),{bytes:42}]));
  const source={characters:{man:{file:'man.glb'},woman:{file:'woman.glb'}},files,call:{faceAtlas:{man:'call-face-man-v24.webp',woman:'call-face-woman-v24.webp'},motion:'activities/call-motion-v24.glb'}};
  const snapshot=structuredClone(source);
  const filtered=filterModelManifest(source,false);
  assert.deepEqual(source,snapshot);
  assert.deepEqual(Object.keys(filtered.characters),['woman']);
  assert.deepEqual(filtered.call.faceAtlas,{woman:'call-face-woman-v24.webp'});
  assert.equal(filtered.call.motion,source.call.motion);
  assert.deepEqual(Object.keys(filtered.files),shared.filter(x=>x.startsWith('models/')).map(x=>x.slice(7)));
  assert.equal(filterModelManifest(source,true),source);
});

test('copy and post-build auditor follow the one shared roster without deleting source assets',async t=>{
  const root=await mkdtemp(join(tmpdir(),'companion-build-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const src=join(root,'public'),out=join(root,'dist');
  async function write(dir,file){await mkdir(dirname(join(dir,file)),{recursive:true});await writeFile(join(dir,file),'sample');}
  for(const file of [...disabled,...shared])await write(src,file);
  await copyShippedPublic(src,out);
  for(const file of [...disabled,...shared]){
    assert.equal(await readFile(join(src,file),'utf8'),'sample');
    if(disabled.includes(file)&&!MARKO_ENABLED)
      await assert.rejects(readFile(join(out,file)),{code:'ENOENT'});
    else assert.equal(await readFile(join(out,file),'utf8'),'sample');
  }
  await assertShippedCompanionAssets(out);
  await write(out,'video-mode/media-r5/neural-packs/v4/marko-3/state-listen.mp4');
  if(MARKO_ENABLED)await assertShippedCompanionAssets(out);
  else await assert.rejects(assertShippedCompanionAssets(out),/Disabled Marko asset/);
});
