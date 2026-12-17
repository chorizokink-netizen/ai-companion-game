/** Extract bind rig and skin-weight donor geometry only; never use their meshes in the final avatar. */
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'meshoptimizer';
import {decodeForAudit} from '../decode-talkinghead-audit.mjs';
import assert from 'node:assert/strict';
await MeshoptDecoder.ready;
const [src,dest]=process.argv.slice(2);
assert(src&&dest&&src!==dest,'node scripts/metahuman/rig-template.mjs <Rocketbox.glb> <private-donor.glb>');
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const document=await io.read(src),root=document.getRoot();
// Strip appearance and morphs before passing to Blender. Only bind matrices,
// topology and skin weights are consumed; donor geometry is never exported.
for(const mesh of root.listMeshes()){
  const extras={...mesh.getExtras()};delete extras.targetNames;mesh.setExtras(extras);mesh.setWeights([]);
  for(const p of mesh.listPrimitives()){
    p.setMaterial(null);
    for(const t of p.listTargets())t.dispose();
  }
}
for(const tex of root.listTextures())tex.dispose();
for(const material of root.listMaterials())material.dispose();
for(const animation of root.listAnimations())animation.dispose();
await decodeForAudit(document);
for(const ext of root.listExtensionsUsed())ext.dispose();
await io.write(dest,document);
