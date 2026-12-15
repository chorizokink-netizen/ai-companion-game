import fs from 'node:fs/promises';
import {AnimationMixer, Matrix4, Vector3, LoopRepeat} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'meshoptimizer';
globalThis.self=globalThis;
globalThis.createImageBitmap=async(blob)=>{
  const d=new DataView(await blob.arrayBuffer());
  return {width:d.byteLength>=24&&d.getUint32(0)===0x89504e47?d.getUint32(16):1,height:d.byteLength>=24&&d.getUint32(0)===0x89504e47?d.getUint32(20):1,close(){}};
};
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const dir=process.argv[2];
const load=async file=>{const f=await fs.readFile(dir+'/'+file);return loader.parseAsync(f.buffer.slice(f.byteOffset,f.byteOffset+f.byteLength),dir+'/');};
const matrixEq=(a,b)=>a.elements.every((x,i)=>Math.abs(x-b.elements[i])<3e-5);
const pairs=[];
for(const [sex,g,p] of [['woman','F','Female'],['man','M','Male']]){
  const avatar=await load(sex+'.glb');
  const body=avatar.scene.getObjectByName(p+'_Body');
  const hair=await load('hair-'+sex+'.glb');
  const mixer=new AnimationMixer(avatar.scene);
  for(const clip of avatar.animations){
    const action=mixer.clipAction(clip).setLoop(LoopRepeat,Infinity).play();
    const pos=new Vector3();avatar.scene.updateMatrixWorld(true);
    mixer.setTime(clip.duration*.30);avatar.scene.updateMatrixWorld(true);
    if(!body?.skeleton?.bones?.length || !body.getVertexPosition(0,pos).toArray().every(Number.isFinite))throw Error(sex+' '+clip.name+' invalid');
    action.stop();
  }
  if(avatar.animations.length!==10)throw Error(sex+' wrong clip count');
  function rigEq(o) {
    const src=o.skeleton,dst=body.skeleton;
    if(src.bones.length!==dst.bones.length || !matrixEq(o.bindMatrix,body.bindMatrix))throw Error(o.name+' inconsistent skeleton');
    for(let i=0;i<dst.bones.length;i++){
      if (src.bones[i].name!==dst.bones[i].name || !matrixEq(src.boneInverses[i],dst.boneInverses[i]))throw Error(o.name+' invalid bind '+i);
    }
  }
  for(const n of ['Crop','Sweep','Bob','Tied']){
    const m=hair.scene.getObjectByName('Hair_'+g+'_'+n);rigEq(m);pairs.push(m.name);
  }
  for(const o of ['home','sweater','formal','sport']){
    const gltf=await load('outfit-'+sex+'-'+o+'.glb');
    const outfit=gltf.scene.getObjectByName('Outfit_'+g+'_'+o),skin=gltf.scene.getObjectByName('Skin_'+g+'_'+o);
    // Material-split nodes may be groups: test each skinned primitive.
    outfit.traverse(x=>{if(x.isSkinnedMesh)rigEq(x)});
    rigEq(skin);
    if(JSON.stringify(skin.morphTargetDictionary)!==JSON.stringify(body.morphTargetDictionary))throw Error(skin.name+' morph order');
    pairs.push(skin.name);
  }
}
const room=await load('room.glb');
if(!room.scene.getObjectByName('Anchor_SofaSeat'))throw Error('Missing room anchor');
let primitives=0;room.scene.traverse(x=>{if(x.isMesh){primitives++;if(!x.geometry.attributes.uv1)throw Error('Missing lightmap UV at '+x.name)}});
console.log(JSON.stringify({parser:'Three.js GLTFLoader + MeshoptDecoder',characterClips:20,swappableMeshes:pairs,roomLightmappedPrimitives:primitives,texturePixelDecode:'not exercised in Node'},null,2));
