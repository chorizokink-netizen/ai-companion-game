import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {meshopt,prune,simplifyPrimitive,textureCompress,weld} from '@gltf-transform/functions';
import {MeshoptDecoder,MeshoptEncoder,MeshoptSimplifier} from 'meshoptimizer';
import sharp from 'sharp';
import {mkdir} from 'node:fs/promises';

const [female,male,out='public/talkinghead']=process.argv.slice(2);
if(!female||!male)throw Error('Usage: node scripts/prepare-talkinghead-models.mjs MPFB.glb VALID-Male.glb [out]');
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready,MeshoptSimplifier.ready]);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
const aliases={
  AE_AA:'viseme_aa',AO_a:'viseme_O',Ax_E:'viseme_E',TD_I:'viseme_I',UW_U:'viseme_U',
  FV:'viseme_FF',S:'viseme_SS',SH_CH:'viseme_CH',MPB_Up:'viseme_PP',KG:'viseme_kk',
  ReyeClose:'eyeBlinkRight',LeyeClose:'eyeBlinkLeft',ReyeOpen:'eyeWideRight',LeyeOpen:'eyeWideLeft',
  Rsquint:'eyeSquintRight',Lsquint:'eyeSquintLeft',RsmileOpen:'mouthSmileRight',LsmileOpen:'mouthSmileLeft',
  RmouthSad:'mouthFrownRight',LmouthSad:'mouthFrownLeft',MouthOpen:'jawOpen',
  RbrowUp:'browOuterUpRight',LbrowUp:'browOuterUpLeft',RbrowDown:'browDownRight',LbrowDown:'browDownLeft',
  Rjaw:'jawRight',Ljaw:'jawLeft',JawFront:'jawForward',Kiss:'mouthPucker',
  RlipUp:'mouthUpperUpRight',LlipUp:'mouthUpperUpLeft',RlipDown:'mouthLowerDownRight',LlipDown:'mouthLowerDownLeft',
};
await mkdir(out,{recursive:true});
for(const [sex,path] of [['female',female],['male',male]]){
 const doc=await io.read(path);
 const root=doc.getRoot();
 for(const animation of root.listAnimations())animation.dispose();
 const useful=/^(viseme_(aa|E|I|O|U|PP|FF|sil)|eye(Blink|Wide|Squint|LookUp|LookDown|LookIn|LookOut)(Left|Right)|mouth(Smile|Frown)(Left|Right)|brow(OuterUp|Down)(Left|Right)|browInnerUp|jawOpen|mouthOpen|mouthPucker)$/;
 await doc.transform(textureCompress({encoder:sharp,targetFormat:'webp',resize:[768,768],quality:82}),weld());
 for(const mesh of root.listMeshes()){
   const extras=mesh.getExtras();
   if(Array.isArray(extras.targetNames)){
     const targetNames=extras.targetNames.map(n=>sex==='male'?(aliases[n.replace(/^h_expressions\./,'').replace(/_h$/,'')]??n):n);
     for(const prim of mesh.listPrimitives()){
       for(const [i,target] of prim.listTargets().entries()){
         if(!useful.test(targetNames[i]??''))prim.removeTarget(target);
         else{target.setName(targetNames[i]);target.setAttribute('NORMAL',null)}
       }
     }
     mesh.setExtras({...extras,targetNames:targetNames.filter(n=>useful.test(n))});
     const weights=mesh.getWeights();
     if(weights.length===targetNames.length)mesh.setWeights(weights.filter((_,i)=>useful.test(targetNames[i])));
     for(const node of root.listNodes().filter(n=>n.getMesh()===mesh)){
       const w=node.getWeights();
       if(w.length===targetNames.length)node.setWeights(w.filter((_,i)=>useful.test(targetNames[i])));
     }
   }
   const name=mesh.getName();
   const small=/eyebrows|eyelashes|teeth/i.test(name);
   const ratio=small?.10:/base|H_DDS/i.test(name)?.30:.49;
   for(const prim of mesh.listPrimitives()){
     simplifyPrimitive(prim,{simplifier:MeshoptSimplifier,ratio,error:small?.012:.003,lockBorder:false});
   }
 }
 await doc.transform(prune({keepAttributes:true,keepSolidTextures:true}),meshopt({encoder:MeshoptEncoder,level:'medium'}));
 await io.write(out+'/'+sex+'.glb',doc);
}
