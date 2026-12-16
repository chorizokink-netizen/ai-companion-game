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
const parsed={};
for(const [file,declared] of Object.entries(manifest.files)){
  const bytes=await readFile(new URL(file,root));
  if(bytes.length!==declared.bytes||createHash('sha256').update(bytes).digest('hex')!==declared.sha256)
    throw new Error(file+': does not match manifest hash/size');
  if(bytes.length>manifest.maxFileBytes)throw new Error(file+': exceeds model budget');
  if(/\.(png|webp)$/.test(file))checkImage(file,bytes);
  if(!file.endsWith('.glb'))continue;
  if(bytes.toString('ascii',0,4)!=='glTF')throw new Error(file+': invalid GLB header');
  const jsonEnd=20+bytes.readUInt32LE(12);
  const gltf=parsed[file]=JSON.parse(bytes.toString('utf8',20,jsonEnd));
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


// A Blender groom is packed as four alternate meshes below the head. All
// styles use the same baked alpha/normal atlas; only one becomes visible.
const metrics=JSON.parse(await readFile(new URL('../assets-src/avatar-metrics.json',import.meta.url),'utf8'));
for(const [sex,key] of [['woman','F'],['man','M']]){
  const spec=manifest.characters[sex], model=parsed[spec.file];
  const geometry=metrics[key];
  const head=model.nodes.find(n=>n.name==='Head');
  const mount=head?.children.map(i=>model.nodes[i]).find(n=>n.name===spec.runtimeHair);
  if(!mount||mount.children.length!==4)throw Error(sex+': expected four standalone grooms on head joint');
  const hardCap=sex==='woman'?6_602_840:6_560_412;
  const cold=[spec.file,spec.outfits[spec.default.outfit].file,'room.glb']
    .reduce((n,f)=>n+manifest.files[f].bytes,0);
  if(cold>hardCap)throw Error(sex+': cold-start GLBs exceeded verified v7: '+cold);
  const counts=[], materials=new Set();
  for(const [style,declared] of Object.entries(spec.runtimeHairCardTriangles)){
    const definition=spec.hairStyles[style];
    const object=mount.children.map(i=>model.nodes[i]).find(n=>n.name===definition.mesh);
    if(!object)throw Error(sex+' '+style+': missing groom '+definition.mesh);
    const groom=object.extras?.groomMetrics;
    if(groom?.layers?.length!==3||groom.cards<230||groom.layers[0]<150||groom.strands<5000)throw Error(sex+' '+style+': missing groom metadata');
    let triangles=0;
    for(const primitive of model.meshes[object.mesh].primitives){
      const mat=model.materials[primitive.material];
      if(!Number.isInteger(primitive.attributes.COLOR_0)||mat.alphaMode!=='MASK'||!mat.normalTexture||!Number.isInteger(mat.pbrMetallicRoughness?.baseColorTexture?.index))
        throw Error(sex+' '+style+': alpha/normal atlas not bound');
      triangles+=model.accessors[primitive.indices].count/3;
      materials.add(primitive.material);
    }
    if(triangles!==declared)throw Error(sex+' '+style+': stale hair triangle budget');
    counts.push(triangles);
  }
  if(materials.size!==1)throw Error(sex+': grooms should share one material');
  const proxy=model.nodes.find(n=>n.name==='Male_Beard_V6');
  const beard=proxy?model.meshes[proxy.mesh].primitives.reduce((t,p)=>t+model.accessors[p.indices].count/3,0):0;
  if(beard!==(spec.beardProxyTriangles??0))throw Error(sex+': stubble proxy geometry budget stale');
  const total=geometry.accessories+Math.max(...Object.values(geometry.outfits))+Math.max(...counts)+beard;
  if(total!==spec.maxRuntimeActiveTriangles||total>30_000)throw Error(sex+': invalid runtime triangles '+total);
  const bytes=[spec.file,'room.glb','interaction-props.glb'].reduce((t,f)=>t+manifest.files[f].bytes,0)+
    Math.max(...Object.values(spec.outfits).map(({file})=>manifest.files[file].bytes));
  if(bytes>9_400_000)throw Error(sex+': avatar, room and props exceed 9.4 MB');
  console.log(sex+': '+total+' active triangles, '+cold+' cold GLB bytes, '+bytes+' with all activities available');
}
