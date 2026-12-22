/** Validate the enabled production rigs and their shipped decoders after building. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'meshoptimizer';
import {ENABLED_COMPANION_IDS} from '../shared/companion-roster.mjs';
import {castGenders} from './companion-build-assets.mjs';

const dist=resolve(process.argv[2]??'dist');
const original=process.argv[3];
const headSize=Number(process.env.ROCKETBOX_HEAD_SIZE??2048);
assert([1024,2048].includes(headSize));
// V2 restores authored 2K head color and normals. Keep the 1.6 MB gate
// when verifying pre-V2 builds and enforce 2.00 MB on the new assets.
const maxModelBytes=headSize===2048?2_000_000:1_600_000;
const rootIO=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
await MeshoptDecoder.ready;
const serviceWorker=await readFile(resolve(dist,'sw.js'),'utf8');
const release=JSON.parse(serviceWorker.match(/^const release = (.*);$/m)?.[1]??'null');
assert(release,'The service worker has no release manifest');
assert.deepEqual(release.enabledCompanionIds,ENABLED_COMPANION_IDS);
assert.deepEqual(Object.keys(release.rocketboxModels),castGenders);
for(const ext of ['js','wasm']){
 const asset=release.buildAssets.find(file=>new RegExp('^assets/basis_transcoder-[^.]+\\.'+ext+'$').test(file));
 assert(asset,'Missing offline decoder asset '+ext);
 assert((await readFile(resolve(dist,asset))).length>1000);
}
const signature=doc=>{
 const root=doc.getRoot();
 const m=root.listMeshes().find(mesh=>mesh.getExtras().targetNames?.length===67);
 assert(m,'Missing facial expression registry');
 const p=m.listPrimitives().find(p=>p.getMaterial().getName()==='Rocketbox_Head');
 assert(p,'Missing head primitive');
 const active=p.listTargets().map(t=>t.getAttribute('POSITION')?.getArray().some(v=>v!==0)??false);
 const joints=root.listSkins().flatMap(s=>s.listJoints().map(j=>j.getName()));
 return {names:m.getExtras().targetNames,active,joints,indices:p.getIndices().getCount(),vertices:p.getAttribute('POSITION').getCount()};
};
for(const [sex,cast] of [['female','mira'],['male','marko']].filter(([sex])=>castGenders.includes(sex))){
 const file='avatars/'+cast+'-rb.glb';
 const path=resolve(dist,file);
 const binary=await readFile(path);
 const json=JSON.parse(binary.subarray(20,20+binary.readUInt32LE(12)).toString());
 for(const key of ['EXT_meshopt_compression','KHR_texture_basisu'])
   assert(json.extensionsRequired.includes(key),'Missing '+key);
 assert(binary.length<=maxModelBytes,cast+' exceeds '+maxModelBytes+' bytes');
 assert(json.images.length===7&&json.images.every(i=>i.mimeType==='image/ktx2'&&Number.isInteger(i.bufferView)&&!i.uri));
 assert(release.rocketboxModels[sex].startsWith(file+'?v='));
 const doc=await rootIO.read(path),sig=signature(doc);
 const primitive=key=>doc.getRoot().listMeshes()[0].listPrimitives().find(p=>p.getMaterial().getName()===key);
 const body=primitive('Rocketbox_Body'),cloth=primitive('Rocketbox_Cloth');
 assert(body&&cloth,'Expected separate body and cloth primitives');
 assert.equal(cloth.getIndices().getCount()/3,cast==='mira'?778:698);
 for(const key of body.listSemantics())assert.equal(cloth.getAttribute(key),body.getAttribute(key));
 assert.equal(cloth.listTargets().length,sig.names.length);
 for(const target of cloth.listTargets())
   for(const key of target.listSemantics())assert(target.getAttribute(key).getArray().every(v=>Math.abs(v)<.000001));
 const cm=cloth.getMaterial();
 for(const tex of [cm.getBaseColorTexture(),cm.getNormalTexture()]){
   const ktx=Buffer.from(tex.getImage());
   assert.equal(ktx[ktx.readUInt32LE(48)+12],166,'Clothing must use UASTC');
   assert(ktx.readUInt32LE(40)>1,'Clothing needs mipmaps');
 }
 assert.equal(new Set(sig.names).size,67);
 for(const name of ['viseme_aa','viseme_PP','mouthSmileLeft','mouthSmileRight','eyeBlinkLeft'])
   assert(sig.active[sig.names.indexOf(name)],name+' is missing or no-op');
 if(original)assert.deepEqual(sig,signature(await rootIO.read(resolve(original,file))));
 for(const material of doc.getRoot().listMaterials()){
   const name=material.getName();
   const want=name.endsWith('_Body')?512:name.endsWith('_Head')?headSize:1024;
   for(const [role,tex] of [['color',material.getBaseColorTexture()],['normal',material.getNormalTexture()]]){
     if(!tex)continue;
     assert.deepEqual(tex.getSize(),[want,want]);
     if(name.endsWith('_Head')&&headSize===2048){
       const ktx=Buffer.from(tex.getImage());
       const dfd=ktx.readUInt32LE(48);
       const color=role==='color';
       assert.equal(ktx.readUInt32LE(40),12,'Head texture needs full mipmap chain');
       assert.equal(ktx[dfd+12],163,'Head texture must be ETC1S');
       assert.equal(ktx[dfd+13],color?1:0,'Head normals must use unspecified DFD primaries');
       assert.equal(ktx[dfd+14],color?2:1,'Head color is sRGB and normals are linear');
     }
   }
 }
 console.log(cast,binary.length,'bytes,',sig.names.length,'named targets,',sig.active.filter(Boolean).length,'nonzero facial deltas,',sig.joints.length,'joints');
}
