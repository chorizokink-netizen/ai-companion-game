import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions';
import {quantize,reorder} from '@gltf-transform/functions';
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer';
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready]);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
const [input,output]=process.argv.slice(2);
const d=await io.read(input);
// < .015 mm surface position error; retain sculpted contour and hand contacts.
await d.transform(quantize({quantizePosition:15,quantizeNormal:10}),reorder({encoder:MeshoptEncoder,target:'size'}));
d.createExtension(EXTMeshoptCompression).setRequired(true)
 .setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
await io.write(output,d);
await io.read(output);
