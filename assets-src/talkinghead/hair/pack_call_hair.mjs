/** Quantize Blender's contiguous color/normal vertices and meshopt-encode standalone call hair. */
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {meshopt} from '@gltf-transform/functions';
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer';
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready]);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
const [input,output]=process.argv.slice(2);
const d=await io.read(input);
await d.transform(meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:15,quantizeNormal:8,quantizeColor:8}));
const bytes=await io.writeBinary(d);
if(bytes.length>400000)throw Error('400 KB cap exceeded: '+bytes.length);
await io.write(output,d);
await io.read(output);
console.log(output,bytes.length);
