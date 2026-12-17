import assert from 'node:assert/strict';
import {stat} from 'node:fs/promises';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP} from '@gltf-transform/extensions';
import {dedup,prune,quantize} from '@gltf-transform/functions';
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer';
import sharp from 'sharp';
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready]);
const [source,dest,credit]=process.argv.slice(2);
assert(source&&dest&&credit);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
const document=await io.read(source),root=document.getRoot();
const lookup=new Map();
for(const mat of root.listMaterials()){
  for(const [role,tex] of [['color',mat.getBaseColorTexture()],['normal',mat.getNormalTexture()]]) {
    if(!tex||lookup.has(tex))continue;
    const size=mat.getName()==='Rocketbox_Head'&&role==='color'?2048:1024;
    const data=await sharp(tex.getImage()).resize({width:size,height:size,fit:'inside',withoutEnlargement:true})
      .webp(role==='normal'?{lossless:true,effort:4}:{quality:87,alphaQuality:85,effort:4}).toBuffer();
    lookup.set(tex,{size:(await sharp(data).metadata()).width,bytes:data.byteLength});
    tex.setImage(data).setMimeType('image/webp');
  }
}
root.getAsset().copyright=credit+'; rig, original hair cards, body and facial action deltas © Microsoft (MIT).';
document.createExtension(EXTTextureWebP).setRequired(true);
for(const mesh of root.listMeshes())for(const p of mesh.listPrimitives())for(const t of p.listTargets())for(const key of t.listSemantics())t.getAttribute(key).setSparse(false);
await document.transform(dedup(),prune({keepAttributes:true,keepSolidTextures:true}),quantize({
 quantizePosition:16,quantizeTexcoord:16,quantizeNormal:14,quantizeWeight:14,quantizeGeneric:16,quantizationVolume:'mesh'
}));
document.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
await io.write(dest,document);
const size=(await stat(dest)).size;
const allBones=new Set(root.listSkins().flatMap(s=>s.listJoints().map(j=>j.getName())));
for(const j of ['Head','LeftEye','RightEye','Hips','Spine','LeftHand','RightHand'])assert(allBones.has(j),j);
const shaped=root.listMeshes().find(m=>m.getExtras().targetNames?.length===67);
assert(shaped,'Missing 67 talking head shape names');
const head=shaped.listPrimitives().find(p=>p.getMaterial().getName()==='Rocketbox_Head');
assert(head,'Head material not found');
const names=shaped.getExtras().targetNames,active=head.listTargets().filter(t=>t.getAttribute('POSITION')?.getArray().some(v=>v!==0)).length;
const visemes = 'sil PP FF TH DD kk CH SS nn RR aa E I O U'.split(' ').map(v=>'viseme_'+v);
const arkit = [
 'browDownLeft browDownRight browInnerUp browOuterUpLeft browOuterUpRight',
 'cheekPuff cheekSquintLeft cheekSquintRight',
 'eyeBlinkLeft eyeBlinkRight eyeLookDownLeft eyeLookDownRight eyeLookInLeft eyeLookInRight',
 'eyeLookOutLeft eyeLookOutRight eyeLookUpLeft eyeLookUpRight eyeSquintLeft eyeSquintRight eyeWideLeft eyeWideRight',
 'jawForward jawLeft jawOpen jawRight',
 'mouthClose mouthDimpleLeft mouthDimpleRight mouthFrownLeft mouthFrownRight mouthFunnel mouthLeft',
 'mouthLowerDownLeft mouthLowerDownRight mouthPressLeft mouthPressRight mouthPucker mouthRight',
 'mouthRollLower mouthRollUpper mouthShrugLower mouthShrugUpper mouthSmileLeft mouthSmileRight',
 'mouthStretchLeft mouthStretchRight mouthUpperUpLeft mouthUpperUpRight noseSneerLeft noseSneerRight tongueOut'
].join(' ').split(' ');
assert.equal(arkit.length,52);
assert.deepEqual([...names].sort(),[...visemes,...arkit].sort(),'ARKit and Oculus target names');
for(const v of ['viseme_aa','viseme_PP','jawOpen','mouthSmileLeft','mouthSmileRight','eyeBlinkLeft','eyeBlinkRight']){
 assert(head.listTargets()[names.indexOf(v)].getAttribute('POSITION')?.getArray().some(x=>x!==0),v);
}
assert(size<=8_000_000&&active>=62);
console.log(JSON.stringify({size,joints:allBones.size,active,names,textures:[...lookup.values()]}));
