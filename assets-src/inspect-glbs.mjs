import fs from 'node:fs/promises';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'meshoptimizer';
import validator from 'gltf-validator';
await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
for (const name of process.argv.slice(2)) {
  const b=await fs.readFile(name);
  if(b.byteLength>8_000_000) throw Error('Size limit exceeded: '+name);
  const j=JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)));
  const d=await io.readBinary(b);
  const sum=d.getRoot().listMeshes().flatMap(m=>m.listPrimitives()).reduce((a,p)=>a+(p.getIndices()?.getCount()||p.getAttribute('POSITION')?.getCount()||0)/3,0);
  const tracks=d.getRoot().listAnimations().map(anim=>{
    let duration=0, endpointError=0, morph=false;
    for(const channel of anim.listChannels()) {
      const samp=channel.getSampler(),inbuf=samp.getInput().getArray(),out=samp.getOutput().getArray();
      morph||=channel.getTargetPath()==='weights';
      duration=Math.max(duration,inbuf[inbuf.length-1]);
      const n=out.length/inbuf.length;
      for(let k=0;k<n;k++)endpointError=Math.max(endpointError,Math.abs(out[k]-out[out.length-n+k]));
    }
    return {name:anim.getName(),duration,morph,endpointError};
  });
  const result=await validator.validateBytes(b, {uri:name});
  console.log(JSON.stringify({name,bytes:b.byteLength,triangles:sum,extensions:j.extensionsUsed,required:j.extensionsRequired,tracks,
    textures:d.getRoot().listTextures().map(x=>[x.getName(),x.getSize()]),materials:d.getRoot().listMaterials().map(m=>[m.getName(),m.getAlphaMode()]),
    skins:d.getRoot().listSkins().map(s=>s.listJoints().map(x=>x.getName())),nodes:j.nodes?.filter(n=>n.mesh!=null).map(n=>n.name),
    errors:result.issues.messages.filter(i=>i.severity===0),warnings:result.issues.messages.filter(i=>i.severity===1).slice(0,8)}));
}
