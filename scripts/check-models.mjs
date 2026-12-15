import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const root=new URL('../public/models/',import.meta.url);
const manifest=JSON.parse(await readFile(new URL('manifest.json',root),'utf8'));
const dimensions=(bytes)=>{
  if(bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) {
    return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
  }
  if(bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP'){
    const kind=bytes.toString('ascii',12,16)
    if(kind==='VP8X')return [1+bytes.readUIntLE(24,3),1+bytes.readUIntLE(27,3)];
    if(kind==='VP8 ' && bytes.readUIntLE(23,3)===0x2a019d)
      return [bytes.readUInt16LE(26)&0x3fff,bytes.readUInt16LE(28)&0x3fff];
    if(kind==='VP8L' && bytes[20]===0x2f){
      const size=bytes.readUInt32LE(21);
      return [1+(size&0x3fff),1+((size>>>14)&0x3fff)];
    }
  }
  if(bytes.readUInt16BE(0)===0xffd8) {
    for(let i=2;i+8<bytes.length;) {
      if(bytes[i++]!==255)throw new Error('Invalid JPEG marker');
      while(bytes[i]===255)i++;
      const marker=bytes[i++];
      const length=bytes.readUInt16BE(i);
      if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
        return [bytes.readUInt16BE(i+5),bytes.readUInt16BE(i+3)];
      }
      if(length<2)break;
      i+=length;
    }
  }
  throw new Error('Unsupported or invalid image');
};
const checkImage=(label,bytes)=>{
  const size=dimensions(bytes);
  if(size.some(n=>n<1||n>manifest.textureMaxDimension))throw new Error(label+': '+size.join(' x '));
};
for(const [file,declared] of Object.entries(manifest.files)){
  const bytes=await readFile(new URL(file,root));
  if(bytes.length!==declared.bytes||createHash('sha256').update(bytes).digest('hex')!==declared.sha256)
    throw new Error(file+': does not match manifest hash/size');
  if(bytes.length>manifest.maxFileBytes)throw new Error(file+': exceeds model budget');
  if(/\.(png|webp)$/.test(file))checkImage(file,bytes);
  if(!file.endsWith('.glb'))continue;
  if(bytes.toString('ascii',0,4)!=='glTF')throw new Error(file+': invalid GLB header');
  const jsonEnd=20+bytes.readUInt32LE(12);
  const gltf=JSON.parse(bytes.toString('utf8',20,jsonEnd));
  if(!gltf.extensionsUsed?.includes(manifest.meshCompression))throw new Error(file+': no mesh compression');
  for(const mesh of gltf.meshes??[])for(const primitive of mesh.primitives){
    const position=gltf.accessors[primitive.attributes.POSITION];
    const index=gltf.accessors[primitive.indices];
    const compressed=a=>gltf.bufferViews[a?.bufferView]?.extensions?.[manifest.meshCompression];
    if(!compressed(position)||!compressed(index))throw new Error(file+': uncompressed mesh '+mesh.name);
  }
  for(const image of gltf.images??[]){
    const view=gltf.bufferViews[image.bufferView],offset=jsonEnd+8+(view.byteOffset??0);
    checkImage(file+': '+(image.name??image.mimeType), bytes.subarray(offset,offset+view.byteLength));
  }
  console.log(file+': geometry and textures verified');
}

// Runtime hair cards replace (they do not layer on top of) the exported hair.
const {Group}=await import('three');
const {makeHairCards}=await import('../src/HairCards.js');
const metrics=JSON.parse(await readFile(new URL('../assets-src/avatar-metrics.json',import.meta.url),'utf8'));
for(const [sex,key] of [['woman','F'],['man','M']]){
  const budget=manifest.characters[sex];
  const geometry=metrics[key];
  const counts=[];
  for(const [style,declared] of Object.entries(budget.runtimeHairCardTriangles)){
    const scene=new Group(),head=new Group();
    scene.add(head);
    const {hair,depth}=makeHairCards(scene,head,style,sex==='man');
    const triangles=hair.geometry.index.count/3;
    if(triangles!==declared)throw Error(sex+' '+style+': stale runtime hair budget');
    const atlas=hair.material.map.image;
    if(Math.max(atlas.width,atlas.height)>manifest.textureMaxDimension)throw Error('Hair atlas exceeds budget');
    counts.push(triangles);
    hair.geometry.dispose();hair.material.dispose();depth.dispose();
  }
  const total=geometry.accessories+Math.max(...Object.values(geometry.outfits))+Math.max(...counts);
  if(total!==budget.maxRuntimeActiveTriangles||total>30_000)throw Error(sex+': invalid runtime triangle budget '+total);
  console.log(sex+': runtime model ≤ '+total+' triangles');
}
