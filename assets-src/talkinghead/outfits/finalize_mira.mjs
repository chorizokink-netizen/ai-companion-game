/** Usage from the game checkout, which supplies the normal glTF deps:
 * node finalize_mira.mjs path/to/production/mira.glb raw-build/ destination/
 * Converts fabric to WebP and weights to normalized U16; retains vertex and bind floats.
 */
import fs from 'node:fs/promises';
import {join} from 'node:path';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {textureCompress} from '@gltf-transform/functions';
import {MeshoptDecoder} from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const [avatar,source,target]=process.argv.slice(2);
await fs.mkdir(target,{recursive:true});
const prod=await io.read(avatar);
const skinned=prod.getRoot().listNodes().find(n=>n.getName()==='Outfit_F_sport');
const srcPrim=skinned.getMesh().listPrimitives()[0];
const count=srcPrim.getIndices().getCount();
if(count!==20130)throw Error('Mira top and pants index ranges need revalidation');
const base=new Map(skinned.getSkin().listJoints().map(b=>[b.getName(),b.getWorldMatrix()]));
const reports={version:1,hide:['Mira_Neckline_Seam'],existingPants:{mesh:'Outfit_F_sport',startIndex:14994,indexCount:5136},accessories:{}};
for(const kind of ['sweater','plaid']){
 const file='mira-top-'+kind+'.glb',doc=await io.read(join(source,file));
 const root=doc.getRoot(),nodes=root.listNodes().filter(n=>n.getMesh());
 if(nodes.length!==1)throw Error('Unexpected mesh set '+file);
 const node=nodes[0],skin=node.getSkin(),bones=skin.listJoints();
 if(bones.length!==base.size)throw Error('Joint count differs');
 const delta=Math.max(...bones.map(b=>Math.max(...b.getWorldMatrix().map((c,i)=>Math.abs(c-base.get(b.getName())?.[i])))));
 if(!(delta<1e-5))throw Error('Rest pose changed: '+delta);
 const bp=skin.getInverseBindMatrices(),test=bp.getArray();
 // World-bind identity for unquantized accessory vertices. Production base uses
 // position-dequantizing inverse binds; reuse accessory inverses, NOT base inverses.
 let matrixError=0;
 for(let j=0;j<bones.length;j++){
  const w=bones[j].getWorldMatrix(),b=Array.from(test.slice(j*16,j*16+16));
  for(let col=0;col<4;col++)for(let row=0;row<4;row++){
   const x=[0,1,2,3].reduce((x,k)=>x+w[k*4+row]*b[col*4+k],0);
   matrixError=Math.max(matrixError,Math.abs(x-(col===row?1:0)));
  }
 }
 if(matrixError>1e-5)throw Error('Unstable accessory inverse binds '+matrixError);
 for(const p of node.getMesh().listPrimitives()){
  const w=p.getAttribute('WEIGHTS_0');if(!w||!p.getAttribute('JOINTS_0'))throw Error('Missing skin attrs');
  const fixed=new Uint16Array(w.getCount()*4);
  for(let i=0;i<w.getCount();i++){
   const a=w.getElement(i,[]),sum=a.reduce((a,b)=>a+b,0);if(Math.abs(sum-1)>1e-4)throw Error('Invalid attachment weight '+sum);
   const q=a.map(v=>Math.round(v*65535/sum));q[a.indexOf(Math.max(...a))]+=65535-q.reduce((s,v)=>s+v,0);fixed.set(q,i*4);
  }
  w.setArray(fixed).setNormalized(true);
 }
 await doc.transform(textureCompress({encoder:sharp,targetFormat:'webp',quality:92,resize:[256,256]}));
 const bytes=await io.writeBinary(doc);
 if(bytes.length>400000)throw Error(file+' exceeds 400,000 byte cap: '+bytes.length);
 await fs.writeFile(join(target,file),bytes);
 reports.accessories[kind]={file,bytes:bytes.length,joints:bones.length,maxBindMatrixError:matrixError,maxJointWorldDelta:delta,mesh:node.getName(),triangles:node.getMesh().listPrimitives().map(p=>p.getIndices().getCount()/3).reduce((a,b)=>a+b,0),materials:root.listMaterials().map(m=>m.getName())};
}
await fs.writeFile(join(target,'mira-outfits-contract.json'),JSON.stringify(reports,null,2)+'\n');
console.log(JSON.stringify(reports,null,2));
