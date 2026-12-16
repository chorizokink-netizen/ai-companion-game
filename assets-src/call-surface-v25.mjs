import fs from 'node:fs/promises'
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'meshoptimizer';
await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
const [out]=process.argv.slice(2)
if(!out)throw Error('Usage: node assets-src/call-surface-v25.mjs OUTPUT_JSON')
const objs={}
for(const f of ['man','woman','outfit-man-sport','outfit-woman-sport']){
 const d=await io.read('public/models/'+f+'.glb')
 for(const n of d.getRoot().listNodes())if(n.getMesh()&&/^(Skin_[MF]_sport|Outfit_[MF]_sport|Male_Lashes|Female_Lashes|Male_Teeth|Female_Teeth|Male_Brows)$/.test(n.getName()))for(const [i,p] of n.getMesh().listPrimitives().entries()){
  const pos=p.getAttribute('POSITION');const uv=p.getAttribute('TEXCOORD_0')
  const rows=Array.from({length:pos.getCount()},(_,j)=>[...pos.getElement(j,[]),...(uv?.getElement(j,[])??[])])
  const nm=n.getName()+(i?':'+i:'')
  objs[nm]={pos:rows,idx:[...p.getIndices().getArray()],m:p.listTargets().map(t=>[...t.getAttribute('POSITION').getArray()]),mNames:n.getMesh().getExtras().targetNames,normal:[...p.getAttribute('NORMAL').getArray()]}

 }
}
for(const [sex,style] of [['woman','Hair_F_Bob'],['man','Hair_M_Crop']]){
 const d=await io.read('public/models/'+sex+'.glb')
 const p=d.getRoot().listNodes().find(n=>n.getName()===style).getMesh().listPrimitives()[0].getAttribute('POSITION')
 objs['groom_'+sex]=Array.from({length:p.getCount()},(_,j)=>p.getElement(j,[]))
}
await fs.writeFile(out,JSON.stringify(objs))
