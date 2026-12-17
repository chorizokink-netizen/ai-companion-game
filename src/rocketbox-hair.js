import {FrontSide, MeshPhysicalMaterial} from 'three';

// Marko's painted scalp is part of the shared head atlas, not the Hair
// material. Ray intersections in the live call locate the front card's
// intersection with that scalp at v=.10–.15. Match the cap's soft sheen to
// the cards only in the dark crown; the forehead and highlights in the eyes
// keep their own finish.
function matchMarkoScalp(material) {
 if(material.userData.rocketboxScalpFinish)return true;
 const previous=material.onBeforeCompile;
 const cacheKey=material.customProgramCacheKey();
 material.onBeforeCompile=function(shader,renderer){
   previous.call(this,shader,renderer);
   shader.fragmentShader=shader.fragmentShader
     .replace('#include <color_fragment>',`#include <color_fragment>
       vec2 rbCrownUV=vMapUv;
       float rbCrown=(1.0-smoothstep(.16,.213,rbCrownUV.y)) *
         smoothstep(.23,.36,rbCrownUV.x) * (1.0-smoothstep(.64,.77,rbCrownUV.x));
       rbCrown*=1.0-smoothstep(.041,.125,dot(diffuseColor.rgb,vec3(.2126,.7152,.0722)));
     `)
     .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
       roughnessFactor=mix(roughnessFactor,.77,rbCrown);
     `)
     .replace('vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;',
       `totalSpecular *= 1.0-.71*rbCrown;
        vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;`);
 };
 material.customProgramCacheKey=()=>cacheKey+'|rocketbox-scalp-finish-v1';
 material.userData.rocketboxScalpFinish=true;
 material.needsUpdate=true;
 return true;
}


/**
 * These Rocketbox exports already contain both windings of every hair card:
 * Marko 352 / Mira 385 position-and-UV-matched pairs. Rendering the material
 * double-sided shades both coincident copies, building up pale seams and halos
 * where the translucent cards overlap. Keep the original front of each copy.
 */
export function refineRocketboxHair(mesh, gender) {
 const source=mesh.material;
 if(!mesh.isMesh||!source?.map||!mesh.geometry?.attributes.uv) return false;
 if(gender==='male'&&source.name==='Rocketbox_Head'&&source.isMeshStandardMaterial) return matchMarkoScalp(source);
 if(source.name!=='Rocketbox_Hair')return false;
 if(source.userData.rocketboxHairFinish) return true;
 const marko=gender==='male';
 const material=new MeshPhysicalMaterial({
   name:source.name,map:source.map,color:source.color,vertexColors:source.vertexColors,
   side:FrontSide,transparent:true,forceSinglePass:true,depthWrite:true,
   alphaTest:.11,metalness:0,roughness:marko?.75:.71,
   anisotropy:.42,anisotropyRotation:Math.PI*.5,specularIntensity:marko?.29:.34,
   clearcoat:0,opacity:source.opacity,
 });
 material.onBeforeCompile=shader=>{
   shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>',`
     // Retain a feathered silhouette, but discard pigment-free fringe before
     // it can shade or write depth. The stronger core stops scalp bleed.
     diffuseColor.a = smoothstep(0.18, 0.79, diffuseColor.a);
     #include <alphatest_fragment>
   `);
 };
 material.customProgramCacheKey=()=> 'rocketbox-hair-card-coverage-v1';
 material.userData.rocketboxHairFinish=true;
 mesh.material=material;
 return true;
}
