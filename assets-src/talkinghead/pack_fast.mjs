import fs from 'node:fs/promises'
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {meshopt,prune,dedup,weld,textureCompress,dequantize} from '@gltf-transform/functions';
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer';
import sharp from 'sharp';
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready]);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
const [input,output,b='13',level='high']=process.argv.slice(2);
const d=await io.read(input),r=d.getRoot();
if(r.listExtensionsUsed().some(e=>e.extensionName==='KHR_mesh_quantization'))await d.transform(dequantize());
for(const a of r.listAccessors())a.setSparse(false);
await d.transform(weld(),prune({keepAttributes:true,keepSolidTextures:true}),dedup(),
textureCompress({encoder:sharp,targetFormat:'webp',quality:88,resize:[1024,1024],pattern:/^(?!.*face-2k).+$/}),
meshopt({encoder:MeshoptEncoder,level,quantizePosition:Number(b),quantizeTexcoord:12,quantizeNormal:10}),
dedup());
const body=r.listNodes().find(n=>/^Skin_[FM]_sport$/.test(n.getName()));
const face=body.getMesh().listPrimitives()[0].getMaterial().getBaseColorTexture();
// This atlas was resized in Blender. Use an explicit WebP color encode
// with full alpha and adaptive chroma fitting; no added or sharpened pixels.
face.setImage(await sharp(face.getImage()).webp({quality:82,effort:6,smartSubsample:true}).toBuffer()).setMimeType('image/webp').setURI('');
for(const tex of r.listTextures()){
 const size=tex.getSize();
 if(tex===face ? size.some(n=>n!==2048) : Math.max(...size)>1024)throw Error('texture size: '+tex.getName()+' '+size);
}
await io.write(output,d);
console.log(output,(await fs.stat(output)).size);
