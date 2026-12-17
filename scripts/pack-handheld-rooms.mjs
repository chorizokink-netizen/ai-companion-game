import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {MeshoptEncoder} from 'meshoptimizer';
import sharp from 'sharp';
const [raw='public/handheld-rooms',out=raw]=process.argv.slice(2);
await MeshoptEncoder.ready;
await mkdir(out,{recursive:true});
// Blender authors the RGB image; Sharp only converts it to a transport format.
const detail=await sharp(resolve(raw,'room-detail.png')).webp({quality:79,effort:6}).toBuffer();
for(const file of ['mira-kitchen-v2.glb','marko-loggia-v2.glb']){
 const original=await readFile(resolve(raw,file));
 const end=20+original.readUInt32LE(12);
 const doc=JSON.parse(original.subarray(20,end));
 const bin=original.subarray(end+8);
 const views=doc.bufferViews;
 const index=doc.accessors[3];
 const width=index.componentType===5123?2:4;
 const decoded=views.map(v=>Buffer.from(bin.subarray(v.byteOffset,v.byteOffset+v.byteLength)));
 const indices=new Uint32Array(index.count);
 for(let i=0;i<indices.length;i++)indices[i]=decoded[3].readUIntLE(width*i,width);
 const [remap]=MeshoptEncoder.reorderMesh(indices,true,true);
 for(let i=0;i<indices.length;i++)decoded[3].writeUIntLE(indices[i],width*i,width);
 for(let j=0;j<3;j++){
   const from=decoded[j], to=Buffer.alloc(from.length), stride=views[j].byteStride;
   for(let i=0;i<remap.length;i++)from.copy(to,remap[i]*stride,i*stride,(i+1)*stride);
   decoded[j]=to;
 }
 const compressed=[];
 let offset=0;
 for(let j=0;j<views.length;j++){
  const mode=j===3?'TRIANGLES':'ATTRIBUTES';
  const byteStride=j===3?width:views[j].byteStride;
  const count=decoded[j].length/byteStride;
  const payload=MeshoptEncoder.encodeGltfBuffer(decoded[j],count,byteStride,mode,0);
  views[j].buffer=1;
  views[j].extensions={EXT_meshopt_compression:{buffer:0,byteOffset:offset,byteLength:payload.byteLength,count,byteStride,mode,filter:'NONE'}};
  compressed.push(payload,Buffer.alloc((4-payload.byteLength%4)%4));
  offset+=Math.ceil(payload.byteLength/4)*4;
 }
 // Embed only in the selected room; the main page/offline shell never fetches it.
 const detailView=views.length;
 views.push({buffer:0,byteOffset:offset,byteLength:detail.byteLength});
 doc.extras={surfaceDetail:{bufferView:detailView,width:2048,height:2048,mimeType:'image/webp'}};
 compressed.push(detail,Buffer.alloc((4-detail.byteLength%4)%4));
 offset+=Math.ceil(detail.byteLength/4)*4;
 doc.extensionsUsed.push('EXT_meshopt_compression');
 doc.extensionsRequired.push('EXT_meshopt_compression');
 doc.buffers=[{byteLength:offset},{byteLength:bin.length,extensions:{EXT_meshopt_compression:{fallback:true}}}];
 const text=Buffer.from(JSON.stringify(doc));
 const json=Buffer.concat([text,Buffer.alloc((4-text.length%4)%4,0x20)]);
 const header=Buffer.alloc(20), body=Buffer.alloc(8);
 header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(28+offset+json.length,8);
 header.writeUInt32LE(json.length,12);header.write('JSON',16);
 body.writeUInt32LE(offset);body.write('BIN\0',4);
 const packed=Buffer.concat([header,json,body,...compressed]);
 await writeFile(resolve(out,file),packed);
 console.log(file,original.length,'→',packed.length,'bytes');
}
