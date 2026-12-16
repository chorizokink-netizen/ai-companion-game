/** Extract exact fitted-asset bind vertices and their skinning influences for Blender QA. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptDecoder} from 'meshoptimizer'
const [models,file]=process.argv.slice(2)
await MeshoptDecoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
const series={}
for(const gender of ['man','woman']){
 const d=await io.read(path.join(models,gender+'.glb'))
 const node=d.getRoot().listNodes().find(n=>n.getName()===(gender==='man'?'Male':'Female')+'_Body')
 const sk=node.getSkin(),jointNames=sk.listJoints().map(j=>j.getName())
 const isHand=n=>/^L_(?:Hand|Thumb_\d|Index_\d|Middle_\d|Ring_\d|Pinky_\d)$/.test(n)
 const rows=[]
 for(const p of node.getMesh().listPrimitives()){
  const a=p.getAttribute('POSITION'),j=p.getAttribute('JOINTS_0'),w=p.getAttribute('WEIGHTS_0'),wp=a.getCount()
  for(let i=0;i<wp;i++){
   const x=a.getElement(i,[0,0,0]),js=j.getElement(i,[0,0,0,0]),ws=w.getElement(i,[0,0,0,0])
   const set=js.map((id,k)=>[jointNames[id],ws[k]]).filter(([,v])=>v>.00005)
   if(set.filter(([n])=>isHand(n)).reduce((acc,[,v])=>acc+v,0)>.58)rows.push({p:x,w:set})
  }
 }
 if(rows.length<100)throw Error('Missing fitted palm vertices for '+gender)
 series[gender]=rows
}
await fs.writeFile(file,JSON.stringify(series))
