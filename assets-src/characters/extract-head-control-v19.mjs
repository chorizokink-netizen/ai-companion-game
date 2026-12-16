// Transport only. Do not deform or resample the game mesh. The pristine
// control and matching clay renders are independently staged in Blender.
import {readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptDecoder} from 'meshoptimizer'

const [input,output]=process.argv.slice(2)
if(!input||!output)throw Error('Usage: node extract-head-control-v19.mjs INPUT_MAN.glb OUTPUT.json')
await MeshoptDecoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
const bytes=await readFile(input)
const doc=await io.readBinary(bytes)
const meshes={}
for(const name of ['Male_Body','Male_Eyes']){
  const node=doc.getRoot().listNodes().find(n=>n.getName()===name)
  if(!node)throw Error('Missing '+name)
  const matrix=node.getWorldMatrix()
  const primitives=node.getMesh().listPrimitives().map(p=>{
    if(p.getMode()!==4)throw Error('Expected triangles')
    const xyz=accessor=>accessor?Array.from({length:accessor.getCount()},(_,i)=>accessor.getElement(i,[0,0,0])).flat():null
    const positions=xyz(p.getAttribute('POSITION'))
    const normals=xyz(p.getAttribute('NORMAL'))
    const triangles=Array.from(p.getIndices().getArray())
    return {positions,normals,triangles,shapeTargets:p.listTargets().length}
  })
  meshes[name]={matrix,primitives}
}
await writeFile(output,JSON.stringify({inputSha256:createHash('sha256').update(bytes).digest('hex'),meshes}))
