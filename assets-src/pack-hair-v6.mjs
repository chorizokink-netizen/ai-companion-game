// Merge Blender groom GLBs into the existing avatars without re-exporting
// their skeleton/cinematic animation or sending an extra startup request.
// Run with npm dependencies installed in assets-src.
// Usage: node assets-src/pack-hair-v6.mjs MODEL_INPUT_DIR GROOM_DIR OUTPUT_DIR
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { copyToDocument, dedup, prune, reorder, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { Matrix4 } from 'three';
import sharp from 'sharp';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const [input, grooms, output] = process.argv.slice(2).map(p=>resolve(p));
if (!output) throw Error('Expected model input, groom, and output directories');
await mkdir(output,{recursive:true});
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready]);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder,
});

const manifest=JSON.parse(await readFile(resolve(input,'manifest.json')));
const groomMetrics=JSON.parse(await readFile(resolve(grooms,'groom-metrics.json')));
const skinBudgets=JSON.parse(await readFile(new URL('avatar-metrics.json',import.meta.url)));
const avatarFiles=(await readdir(input)).filter(f=>/^(man|woman|outfit-(man|woman)-\w+)\.glb$/.test(f));

for(const file of avatarFiles){
  const male=!file.includes('woman'), sex=male?'man':'woman', code=male?'M':'F';
  const base=file===sex+'.glb', spec=manifest.characters[sex];
  const d=await io.read(resolve(input,file));
  const root=d.getRoot();
  if(base){
    const legacy=new Set([...Object.values(spec.hairStyles).map(s=>s.mesh),spec.outfits[spec.default.outfit].mesh]);
    for(const n of root.listNodes()) if(legacy.has(n.getName())) n.dispose();

    const source=await io.read(resolve(grooms,'groom-'+code.toLowerCase()+'.glb'));
    const styles=Object.entries(spec.hairStyles);
    const nodes=styles.map(([,s])=>source.getRoot().listNodes().find(n=>n.getName()===s.mesh));
    if(nodes.some(n=>!n?.getMesh()))throw Error('Missing Blender groom for '+sex);
    const items=copyToDocument(d,source,nodes);
    const head=root.listNodes().find(n=>n.getName()==='Head');
    if(!head)throw Error('Missing head bone '+sex);
    const inv=new Matrix4().fromArray(head.getWorldMatrix()).invert();
    const attach=d.createNode('Hair_V6_RestSpace').setMatrix(inv.toArray());
    head.addChild(attach);
    for(const [style,s] of styles){
      const o=items.get(nodes[styles.findIndex(x=>x[0]===style)]);
      if(!o?.getMesh())throw Error('Unable to copy Blender cards '+s.mesh);
      attach.addChild(o);o.setExtras({...o.getExtras(),groomMetrics:groomMetrics[s.mesh]});
      spec.runtimeHairCardTriangles[style]=groomMetrics[s.mesh].triangles;
      s.colorSlots=['Hair_V6_DryStrands'];
      for(const prim of o.getMesh().listPrimitives()){
        const mat=prim.getMaterial().setAlphaMode('MASK').setAlphaCutoff(.35).setDoubleSided(true).setRoughnessFactor(.87);
        mat.setBaseColorFactor([.44,.32,.25,1]);
      }
    }
    const metric=skinBudgets[code];
    metric.runtimeHair=spec.runtimeHairCardTriangles;
    // The standalone pack is retained for existing external integrations.
    // The game uses embedded Blender cards and never requests hairPack.
    spec.runtimeHair='Hair_V6_RestSpace';
    spec.runtimeHairCardTriangles=metric.runtimeHair;
    const beard=root.listNodes().find(n=>/Beard_V6|Male_Beard/.test(n.getName()));
    const proxyTriangles=beard?.getMesh()?.listPrimitives().reduce((n,p)=>n+p.getIndices().getCount()/3,0)??0;
    spec.beardProxyTriangles=proxyTriangles;
    metric.maxRuntimeActive=metric.accessories+Math.max(...Object.values(metric.outfits))+Math.max(...Object.values(metric.runtimeHair))+proxyTriangles;
    if(metric.maxRuntimeActive>30000)throw Error('Character triangle budget exceeded');
    spec.maxRuntimeActiveTriangles=metric.maxRuntimeActive;
  }else{
    const outfit=Object.values(spec.outfits).find(s=>s.file===file);
    const fitted=root.listNodes().find(n=>n.getName()===outfit.fittedSkinMesh);
    if(!fitted?.getMesh())throw Error('Missing fitted skin '+file);
    // Runtime supplies the identifying skin material from the actor GLB;
    // the variant supplies mesh attributes, morphs, and skin weights only.
    for(const p of fitted.getMesh().listPrimitives())p.setMaterial(null);
  }
  await d.transform(prune({keepAttributes:true,keepSolidTextures:true}),dedup(),
    textureCompress({encoder:sharp,targetFormat:'webp',resize:[1024,1024],quality:91,formats:/png|jpeg/,pattern:/^(?!Groom_Normal$).*/}),
    textureCompress({encoder:sharp,targetFormat:'webp',lossless:true,formats:/png|jpeg/,pattern:/^Groom_Normal$/}),
    reorder({encoder:MeshoptEncoder,target:'size'}));
  (root.listExtensionsUsed().find(x=>x.extensionName==='EXT_meshopt_compression')
    ??d.createExtension(EXTMeshoptCompression)).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
  const [buffer,...others]=root.listBuffers();
  for(const a of root.listAccessors())a.setBuffer(buffer);
  for(const b of others)b.dispose();
  const dest=resolve(output,file);
  await io.write(dest,d); const b=await readFile(dest);
  manifest.files[file]={bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')};
  console.log(file,b.length);
}
for(const sex of ['woman','man']){
  const spec=manifest.characters[sex];
  const bytes=[spec.file,spec.outfits[spec.default.outfit].file,'room.glb','interaction-props.glb']
    .reduce((n,f)=>n+manifest.files[f].bytes,0);
  if(bytes>9400000)throw Error(sex+' cold-start model cap exceeded: '+bytes);
  console.log(sex,'cold start',bytes);
}
await writeFile(resolve(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
await writeFile(resolve(output,'avatar-metrics.json'),JSON.stringify(skinBudgets,null,2)+'\n');
