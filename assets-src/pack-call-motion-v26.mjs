/** Compress Blender-authored call loops only; native normalized rotations. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions'
import {resample} from '@gltf-transform/functions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'

const [input,output]=process.argv.slice(2)
if(!input||!output)throw Error('Use RAW.glb OUTPUT.glb')
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const d=await io.read(input),r=d.getRoot()
assert.equal(r.listMeshes().length,0,'must be animation-only')
assert.equal(r.listTextures().length,0)
await d.transform(resample({tolerance:0.0004}))
const clips=r.listAnimations()
assert.deepEqual(clips.map(a=>a.getName()).sort(),['bye','cheek','hair','hello','listen','mhm','nod','speak','surprise','think'].map(x=>'call_'+x))
for(const a of clips)for(const ch of a.listChannels()){
  const prop=ch.getTargetPath()
  assert.ok(prop==='rotation'||prop==='translation')
  if(prop==='translation')assert.ok(['Hips','Root'].includes(ch.getTargetNode().getName()),'only pelvis can translate')
  const s=ch.getSampler(),out=s.getOutput()
  if(prop==='rotation'&&!out.getNormalized()){
    s.setOutput(out.clone().setArray(Int16Array.from(out.getArray(),x=>Math.round(Math.max(-1,Math.min(1,x))*32767))).setNormalized(true))
    if(out.listParents().every(p=>p.propertyType==='Root'))out.dispose()
  }
}
d.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
const data=await io.writeBinary(d)
assert.ok(data.length<520000,'call motion payload budget')
await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,data)
const decoded=(await io.readBinary(data)).getRoot()
const proof=decoded.listAnimations().map(a=>({
 name:a.getName(),channels:a.listChannels().length,
 duration:Math.max(...a.listSamplers().map(s=>s.getInput().getMax([])[0]))
}))
console.log(JSON.stringify({bytes:data.length,proof},null,2))
