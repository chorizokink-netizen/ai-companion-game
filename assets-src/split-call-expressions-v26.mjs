/** Split, without changing, the existing Blender expression deltas. */
import path from 'node:path'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS,EXTMeshoptCompression} from '@gltf-transform/extensions'
import {prune,reorder} from '@gltf-transform/functions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'
const [source,output]=process.argv.slice(2)
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
for(const family of ['Woman','Man']){
  const d=await io.read(source),r=d.getRoot(),prefix='FaceExpressions'+family
  for(const scene of r.listScenes())for(const n of scene.listChildren())
    if(!n.getName().startsWith(prefix))scene.removeChild(n)
  await d.transform(prune({keepAttributes:true,keepLeaves:false}),reorder({encoder:MeshoptEncoder,target:'size'}))
  d.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
  if(!r.listNodes().some(n=>n.getName()===prefix+'Body'))throw Error('Missing Blender expressions')
  await io.write(path.join(output,'call-expressions-'+family.toLowerCase()+'-v26.glb'),d)
}
