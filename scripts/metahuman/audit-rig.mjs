/** Compare the candidate's actual rest axes with the Rocketbox mocap donor. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'meshoptimizer';
import {Matrix4,Quaternion,Vector3} from 'three';
const [reference,candidate]=process.argv.slice(2);
assert(reference&&candidate,'node scripts/metahuman/audit-rig.mjs <canonical.glb> <candidate.glb>');
await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const contract=JSON.parse(await readFile(new URL('./contract.json',import.meta.url)));
const docs=await Promise.all([reference,candidate].map(p=>io.read(p)));
const [mapA,mapB]=docs.map(d=>new Map(d.getRoot().listNodes().map(n=>[n.getName(),n])));
const matrix=n=>new Matrix4().fromArray(n.getWorldMatrix());
const orientation=m=>new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(m)).normalize();
const restPosition=m=>new Vector3().setFromMatrixPosition(m);
let maxDegrees=0,maxMeters=0;
for(const name of ['Armature',...contract.bones]){
  const a=mapA.get(name),b=mapB.get(name);
  assert(a&&b,'Missing '+name);
  assert.equal(a.getParentNode()?.getName(),b.getParentNode()?.getName(),`Hierarchy changed at ${name}`);
  const am=matrix(a),bm=matrix(b);
  const deg=orientation(am).angleTo(orientation(bm))*180/Math.PI;
  const drift=restPosition(am).distanceTo(restPosition(bm));
  assert(deg<.15,`${name} basis drift ${deg}°`);
  assert(drift<.0004,`${name} bind pivot drift ${drift} m`);
  maxDegrees=Math.max(maxDegrees,deg);maxMeters=Math.max(maxMeters,drift);
}
console.log(JSON.stringify({reference,candidate,bones:contract.bones.length,maxDegrees,maxMeters}));
