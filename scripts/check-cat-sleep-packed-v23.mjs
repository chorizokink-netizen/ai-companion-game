/** Compare real packed (node TRS + animation samples) pose to Blender world-space bones. */
import * as fs from 'node:fs/promises'
import assert from 'node:assert/strict'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptDecoder} from 'meshoptimizer'
import {Matrix4,Quaternion,Vector3} from 'three'
const [file,metrics]=process.argv.slice(2)
if(!file||!metrics)throw Error('Use PACKED.glb BLENDER-IK.json')
await MeshoptDecoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
const r=(await io.read(file)).getRoot()
const a=r.listAnimations().find(x=>x.getName()==='cat_sleep')
const stats=JSON.parse(await fs.readFile(metrics,'utf8'))
assert.ok(a)
const nodes=new Map(r.listNodes().map(q=>[q.getName(),q]))
const errors=[]
for(const [frame,positions] of stats.poses.entries()){
 const t=frame/30,map=new Map()
 for(const ch of a.listChannels()){
  const n=ch.getTargetNode(),kind=ch.getTargetPath()
  if(kind==='weights')continue
  const s=ch.getSampler(),inT=s.getInput(),out=s.getOutput()
  let i=0
  while(i<inT.getCount()-1&&inT.getScalar(i+1)<t)i++
  const j=Math.min(inT.getCount()-1,i+1)
  const u=i===j?0:Math.min(1,Math.max(0,(t-inT.getScalar(i))/(inT.getScalar(j)-inT.getScalar(i))))
  const b=out.getElement(i,[]),c=out.getElement(j,[])
  const value=kind==='rotation'?new Quaternion(...b).normalize().slerp(new Quaternion(...c).normalize(),u).toArray()
    :b.map((x,k)=>x+u*(c[k]-x))
  if(!map.has(n))map.set(n,new Map())
  map.get(n).set(kind,value)
 }
 const computed=new Map()
 function world(n){
  assert.ok(n)
  if(computed.has(n))return computed.get(n)
  const g=map.get(n)??new Map()
  const x=new Matrix4().compose(new Vector3(...(g.get('translation')??n.getTranslation())),
    new Quaternion(...(g.get('rotation')??n.getRotation())),new Vector3(...(g.get('scale')??n.getScale())))
  if(n.getParentNode())x.premultiply(world(n.getParentNode()))
  computed.set(n,x);return x
 }
 for(const [name,[x,y,z]] of Object.entries(positions)){
  const computed=new Vector3().setFromMatrixPosition(world(nodes.get('Cat_'+name)))
  const expected=new Vector3(x,z,-y)
  errors.push(computed.distanceTo(expected)*1000)
 }
}
const max=Math.max(...errors)
assert.ok(max<.2,'Packed normalized actual joint positions differ by '+max+'mm')
console.log(JSON.stringify({jointSamples:errors.length,maxBlenderToPackedErrorMm:max},null,2))
