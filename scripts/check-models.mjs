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
  const isCallAtlas=Object.values(manifest.call?.faceAtlas??{}).includes(label)
  const max=isCallAtlas?manifest.call.faceResolution:manifest.textureMaxDimension
  if(size.some(n=>n<1||n>max)||isCallAtlas&&!size.every(n=>n===2048))
    throw new Error(label+': '+size.join(' x '));
};
// Frozen WebKit-v8 byte budget: one actor + selected outfit + room.
const baselineV8={
  woman:{home:6_380_996,sweater:6_265_016,formal:6_257_376,sport:6_220_364},
  man:{home:6_341_464,sweater:6_265_336,formal:6_334_328,sport:6_294_116},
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
  if(gltf.meshes?.length&&!gltf.extensionsUsed?.includes(manifest.meshCompression))throw new Error(file+': no mesh compression');
  for(const mesh of gltf.meshes??[])for(const primitive of mesh.primitives){
    const position=gltf.accessors[primitive.attributes.POSITION];
    const index=gltf.accessors[primitive.indices];
    const compressed=a=>gltf.bufferViews[a?.bufferView]?.extensions?.[manifest.meshCompression];
    if(!compressed(position)||(primitive.mode!==0&&!compressed(index)))throw new Error(file+': uncompressed mesh '+mesh.name);
  }
  for(const image of gltf.images??[]){
    const view=gltf.bufferViews[image.bufferView],offset=jsonEnd+8+(view.byteOffset??0);
    checkImage(file+': '+(image.name??image.mimeType), bytes.subarray(offset,offset+view.byteLength));
  }
  console.log(file+': geometry and textures verified');
}


// A Blender groom is packed as four alternate meshes below the head. All
// styles share their baked alpha/normal atlas except the separately baked
// V18 male crop; only one becomes visible.
const metrics=JSON.parse(await readFile(new URL('../assets-src/avatar-metrics.json',import.meta.url),'utf8'));
for(const [sex,key] of [['woman','F'],['man','M']]){
  const spec=manifest.characters[sex], model=parsed[spec.file];
  const geometry=metrics[key];
  const head=model.nodes.find(n=>n.name==='Head');
  const mount=head?.children.map(i=>model.nodes[i]).find(n=>n.name===spec.runtimeHair);
  if(!mount||mount.children.length!==4)throw Error(sex+': expected four standalone grooms on head joint');
  const budget=baselineV8[sex], shared=manifest.files[spec.file].bytes+manifest.files[manifest.room.file].bytes;
  for(const outfit of ['home','sweater','hoodie','formal','sport']){
    const entry=spec.outfits[outfit], model=entry&&parsed[entry.file];
    if(!model)throw Error(sex+': missing '+outfit);
    const cold=shared+manifest.files[entry.file].bytes;
    // Hoodie is new; it must fit the largest prior outfit allowance.
    const cap=budget[outfit]??Math.max(...Object.values(budget));
    if(cold>cap)throw Error(sex+' '+outfit+': v8 cold GLB cap '+cap+' exceeded by '+(cold-cap));
    if(!model.nodes?.some(n=>n.name===entry.mesh)||!model.nodes?.some(n=>n.name===entry.fittedSkinMesh))
      throw Error(sex+' '+outfit+': outfit or fitted skin is missing');
    const materialNames=new Set(model.materials?.map(m=>m.name));
    if(!entry.colorSlots?.length||!entry.colorSlots.every(name=>materialNames.has(name)))
      throw Error(sex+' '+outfit+': dye target is missing');
    if(['home','sweater','hoodie'].includes(outfit)){
      const garment=model.meshes[model.nodes.find(n=>n.name===entry.mesh).mesh];
      const folded=garment.primitives.some(p=>{
        const mat=model.materials[p.material];
        return entry.colorSlots.includes(mat?.name)&&mat.name.startsWith('Clothing_Lounge_')&&
          Number.isInteger(mat.normalTexture?.index);
      });
      if(!folded)throw Error(sex+' '+outfit+': missing colorable cloth with baked normals');
    }
  }
  const cold=shared+manifest.files[spec.outfits[spec.default.outfit].file].bytes;
  const counts=[], materials=new Set();
  const cropMaterials=new Set();
  for(const [style,declared] of Object.entries(spec.runtimeHairCardTriangles)){
    const definition=spec.hairStyles[style];
    const object=mount.children.map(i=>model.nodes[i]).find(n=>n.name===definition.mesh);
    if(!object)throw Error(sex+' '+style+': missing groom '+definition.mesh);
    const groom=object.extras?.groomMetrics;
    if(groom?.layers?.length!==3||groom.cards<230||groom.layers[0]<150||groom.strands<5000)throw Error(sex+' '+style+': missing groom metadata');
    let triangles=0;
    for(const primitive of model.meshes[object.mesh].primitives){
      const mat=model.materials[primitive.material];
      if(!definition.colorSlots.includes(mat.name)||!Number.isInteger(primitive.attributes.COLOR_0)||mat.alphaMode!=='MASK'||mat.alphaCutoff!==.62||!mat.normalTexture||!Number.isInteger(mat.pbrMetallicRoughness?.baseColorTexture?.index))
        throw Error(sex+' '+style+': alpha/normal atlas not bound');
      triangles+=model.accessors[primitive.indices].count/3;
      (sex==='man'&&style==='crop'&&mat.name==='Hair_V18_Crop_Pigment'
        ?cropMaterials:materials).add(primitive.material);
    }
    if(triangles!==declared)throw Error(sex+' '+style+': stale hair triangle budget');
    counts.push(triangles);
  }
  const hasDedicatedCrop=sex==='man'&&spec.hairStyles.crop.colorSlots.includes('Hair_V18_Crop_Pigment');
  if(materials.size!==1||cropMaterials.size!==(hasDedicatedCrop?1:0))throw Error(sex+': unexpected groom material layout');
  const proxy=model.nodes.find(n=>n.name==='Male_Beard_V6');
  const beard=proxy?model.meshes[proxy.mesh].primitives.reduce((t,p)=>t+model.accessors[p.indices].count/3,0):0;
  if(beard!==(spec.beardProxyTriangles??0))throw Error(sex+': stubble proxy geometry budget stale');
  const total=geometry.accessories+Math.max(...Object.values(geometry.outfits))+Math.max(...counts)+beard;
  if(total!==spec.maxRuntimeActiveTriangles||total>30_000)throw Error(sex+': invalid runtime triangles '+total);
  if(total+Math.max(...counts)>30_000)throw Error(sex+': core and soft-edge pass exceed the mobile avatar draw budget');
  const bytes=[spec.file,'room.glb','interaction-props.glb'].reduce((t,f)=>t+manifest.files[f].bytes,0)+
    Math.max(...Object.values(spec.outfits).map(({file})=>manifest.files[file].bytes));
  if(bytes>9_400_000)throw Error(sex+': avatar, room and props exceed 9.4 MB');
  console.log(sex+': '+total+' active triangles, '+cold+' cold GLB bytes, '+bytes+' with all activities available');
}

for(const [station,spec] of Object.entries(manifest.activities??{})){
  const propsFiles=[spec.file,spec.maleFile].filter(Boolean)
  const motionFiles=[spec.motion,spec.maleMotion].filter(Boolean)
  const mustMove=spec.attached.filter(n=>n!=='MovieBlanket')
  if(![...propsFiles,...motionFiles].every(f=>f.startsWith('activities/'+station)))
    throw Error(station+': assets not isolated')
  for(const file of propsFiles){
    const checked=parsed[file]
    for(const name of [...spec.attached,...(spec.local??[]),...(spec.scenery??[]),...Object.keys(spec.fixed)])
      if(!checked?.nodes.some(n=>n.name===name))throw Error(file+': missing prop '+name)
    if(spec.ambientClip&&!checked.animations?.some(a=>a.name===spec.ambientClip))throw Error(file+': missing ambient track')
  }
  for(const file of motionFiles){
    const motion=parsed[file], anim=motion?.animations?.[0]
    const targets=new Set(anim?.channels.map(channel=>motion.nodes[channel.target.node].name))
    if(motion?.meshes?.length||!['R_Hand','L_Hand',...mustMove].every(n=>targets.has(n)))
      throw Error(file+': expected standalone body and prop tracks')
  }
  const bytesFor=(props,motion)=>manifest.files[props].bytes+manifest.files[motion].bytes
  const byAvatar=[bytesFor(spec.file,spec.motion),bytesFor(spec.maleFile??spec.file,spec.maleMotion??spec.motion)]
  const bytes=Math.max(...byAvatar)
  if(bytes>750_000)throw Error(station+': activity over mobile budget')
  if(station==='movie'&&spec.scenery&&(byAvatar[0]>226360||byAvatar[1]>226164))
    throw Error('movie: v12 per-avatar mobile budget exceeded: '+byAvatar.join('/'))
  console.log(station+': '+bytes+' bytes on selection')
}

const callFiles=manifest.call?[...Object.values(manifest.call.faceAtlas),...Object.values(manifest.call.surface??{}),manifest.call.browFibres,manifest.call.roomPlate,manifest.call.grain,manifest.call.motion,manifest.call.visemes,...Object.values(manifest.call.expressions)]:[]
if(manifest.life){
  if(manifest.activities?.movie?.scenery&&Object.entries(manifest.files).reduce((sum,[name,f])=>sum+([manifest.customization?.faceFile,manifest.customization?.maleAgeTexture,manifest.pet?.file,...callFiles].includes(name)||/^(styles|decor)\//.test(name)?0:f.bytes),0)>18_277_718)throw Error('v13: declared model payload exceeds v12');
  const file=manifest.life.file, pack=parsed[file]
  const clips=['walk_v12','pivot_left_v12','pivot_right_v12','sit_movie_v12','sit_movie_man_v12',
    'sit_game_v12','sit_game_man_v12','sit_tea_v12','Chat_Nod','Chat_HeadTilt','Chat_HandGesture','Chat_LookCamera']
  for(const side of ['left','right'])for(const n of [15,30,45,60,75])clips.push('pivot_'+side+'_'+n+'_v12')
  if(manifest.files[file].bytes>691780||pack.animations?.length!==clips.length||
    !clips.every(name=>pack.animations.some(clip=>clip.name===name)))
    throw Error('v12: shared animation pack size/clip contract')
  for(const name of ['FaceExpressionsWomanBody','FaceExpressionsManBody']){
    const node=pack.nodes.find(n=>n.name===name)
    const mesh=pack.meshes[node?.mesh]
    if(mesh?.primitives[0]?.targets?.length!==5||mesh.extras?.targetNames?.join('|')!=='Joy|Thought|Sadness|Surprise|ShySmile')
      throw Error('v12: invalid expression carrier '+name)
  }
  console.log(file+': '+manifest.files[file].bytes+' bytes, 22 clips and five face keys per avatar')
}

if(manifest.customization){
  const c=manifest.customization, pack=parsed[c.faceFile]
  if(!pack||manifest.files[c.faceFile].bytes>300_000||pack.animations?.length||
    JSON.stringify(c.heightCm)!=='[166,184]'||c.physiques.length!==3)
    throw Error('v14: customization pack or bounds invalid')
  const labels=['CustomEyeShape','CustomNose','CustomLips','CustomJaw','CustomBrows','CustomAge']
  if(c.identities)labels.push('CustomAgeLines','PhysiqueFaceFull','Identity1','Identity2','Identity3','Identity4')
  for(const gender of ['Woman','Man']){
    const carrier=pack.nodes.find(n=>n.name==='FaceCustomization'+gender+'Body')
    const mesh=pack.meshes[carrier?.mesh]
    const names=mesh?.extras?.targetNames??[]
    const signed=gender==='Man'&&c.maleStockEndpoints
    const expected=signed?[...labels,...labels.slice(0,6).map(k=>k+'Neg'),'PhysiqueFaceFullNeg']:labels
    if(names.length!==expected.length||mesh?.primitives[0]?.targets?.length!==expected.length||
      (signed?!expected.every(key=>names.includes(key)):names.join('|')!==labels.join('|')))
      throw Error('Incomplete face carrier for '+gender)
  }
  console.log(c.faceFile+': '+manifest.files[c.faceFile].bytes+' bytes on customization, six sliders plus identity, age folds and physique keys')
}

if(manifest.roomDesign){
  const {styles,decor}=manifest.roomDesign
  if(Object.keys(styles).length!==3||Object.keys(decor).length!==5)throw Error('v16: incorrect number of optional room sets')
  const styleRoles=['Style_Wall','Style_Floor0','Style_Sofa','Style_Curtain']
  for(const [id,file] of Object.entries(styles)){
    const style=parsed[file]
    const names=new Set(style?.materials?.map(m=>m.name))
    if(!file.startsWith('styles/')||manifest.files[file].bytes>200_000||
       !style?.nodes?.some(n=>n.name==='StyleSwatches')||!styleRoles.every(r=>names.has(r)))
      throw Error('v16: missing/oversize room style '+id)
    console.log(id+': '+manifest.files[file].bytes+' bytes on style selection')
  }
  for(const [id,spec] of Object.entries(decor)){
    if(!spec.file.startsWith('decor/')||manifest.files[spec.file].bytes>160_000||
       !parsed[spec.file]?.nodes?.some(n=>n.name===spec.node)||spec.position.length!==3||!spec.position.every(Number.isFinite))
      throw Error('v16: invalid decor '+id)
  }
}

if(manifest.pet){
  const pet=manifest.pet, pack=parsed[pet.file], size=manifest.files[pet.file]?.bytes
  if(!pack||!size||size>400000||!pack.nodes.some(n=>n.name===pet.ballNode))throw Error('Missing/oversized cat pack')
  const triangles=pack.meshes.flatMap(m=>m.primitives).reduce((t,p)=>t+pack.accessors[p.indices].count/3,0)
  if(triangles!==pet.trianglesIncludingToy||triangles>3000)throw Error('Cat triangle budget '+triangles)
  if(!pack.materials.some(m=>m.name==='Cat_Fur_V21'&&m.pbrMetallicRoughness?.baseColorTexture))
    throw Error('Cat has no packed coat atlas')
  const names=new Set(pack.animations.map(a=>a.name))
  const expected=['cat_sleep','cat_walk_in_place','cat_sofa_sit','cat_purr','cat_rub','cat_play','pet_cat_woman','pet_cat_man']
  if(expected.some(n=>!names.has(n)))throw Error('Cat pack is missing activity clips')
  if(pet.file==='pets/cat-v22.glb'){
    const clip=pack.animations.find(a=>a.name==='cat_petting')
    if(!clip?.channels.some(c=>c.target.path==='weights')||
       !clip.channels.some(c=>c.target.path==='rotation'))
      throw Error('Synchronized cat petting needs eyes and body animation')
    const duration=a=>Math.max(...a.samplers.map(s=>pack.accessors[s.input].max[0]))
    for(const n of ['pet_cat_man','pet_cat_woman'])
      if(Math.abs(duration(clip)-duration(pack.animations.find(a=>a.name===n)))>.001)
        throw Error('Cat and human petting loops have different durations')
  }

  const ball=pack.nodes.findIndex(n=>n.name===pet.ballNode)
  if(!pack.animations.find(a=>a.name==='cat_play').channels.some(c=>c.target.node===ball&&c.target.path==='translation'))
    throw Error('Cat ball does not move')
  console.log(pet.file+': '+size+' bytes and '+triangles+' triangles including the toy')
}

if(manifest.call){
  const c=manifest.call
  const p=parsed[c.visemes], motion=parsed[c.motion]
  const labels=['A','E','I','O','U','MBP','FV','Rest'].map(x=>'Viseme_'+x)
  for(const name of ['FaceVisemesWomanBody','FaceVisemesManBody']){
    const node=p.nodes.find(n=>n.name===name)
    const keys=p.meshes[node?.mesh]?.extras?.targetNames
    if(!keys||labels.some(k=>!keys.includes(k)))throw Error('Missing call mouth shape '+name)
  }
  if(motion.animations?.map(a=>a.name).sort().join()!=='call_bye,call_cheek,call_hair,call_hello,call_listen,call_mhm,call_nod,call_speak,call_surprise,call_think')throw Error('Incomplete portable call assets')
  for(const [sex,spec] of Object.entries(manifest.characters)){
    const expression=parsed[c.expressions[sex]]
    const family=sex[0].toUpperCase()+sex.slice(1)
    if(expression.animations?.length||!expression.nodes.some(n=>n.name==='FaceExpressions'+family+'Body'))throw Error('Incomplete expressions '+sex)
    const persistent=[spec.file,c.faceAtlas[sex],c.motion,c.visemes,c.expressions[sex],c.roomPlate,c.grain,manifest.customization.faceFile,
      sex==='man'?manifest.customization.maleAgeTexture:undefined].filter(Boolean)
    const outfit=spec.outfits[c.portraitOutfit]
    if(!outfit)throw Error('Missing call portrait outfit: '+sex)
    const base=Object.values(spec.hairStyles).map(hair=>{
      const paths=[...persistent,outfit.file,hair.file].filter(Boolean)
      return [...new Set(paths)].reduce((n,f)=>n+manifest.files[f].bytes,0)
    })
    const peak=Math.max(...base)
    const closeup=peak+(manifest.files[c.surface?.[sex]]?.bytes??0)+(sex==='man'?(manifest.files[c.browFibres]?.bytes??0):0)
    if(closeup>c.headByteCap)throw Error(sex+' call '+closeup+' exceeds '+c.headByteCap)
    console.log(sex+': '+closeup+' B maximum call GLB/texture payload, including clothing, hair and face settings')
  }
}
