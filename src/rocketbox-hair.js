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
   side:FrontSide,transparent:true,forceSinglePass:true,depthWrite:marko,
   alphaTest:marko?.11:.026,metalness:0,roughness:marko?.78:.75,
   anisotropy:.42,anisotropyRotation:Math.PI*.5,specularIntensity:marko?.24:.28,
   clearcoat:0,opacity:source.opacity,
 });
 material.onBeforeCompile=shader=>{
   // Mira’s light fringe must not punch a hard depth edge through adjacent
   // translucent strands. Opaque face and body still occlude it normally.
   // The front card intersects the painted scalp at full source alpha.
   // Follow its *authored right UV boundary*, not a screen-space band.
   // These knots are the front fringe island's root edge (0–1 atlas UV).
   const fringe=marko?'':`
     float hb = vMapUv.y;
     if (hb > .395 && hb < .718) {
       float root;
       if (hb < .432268) root=mix(.518429,.534636,(hb-.396369)/.035899);
       else if (hb < .481238) root=mix(.534636,.554606,(hb-.432268)/.048970);
       else if (hb < .527430) root=mix(.554606,.563228,(hb-.481238)/.046192);
       else if (hb < .581939) root=mix(.563228,.558598,(hb-.527430)/.054509);
       else if (hb < .626040) root=mix(.558598,.547578,(hb-.581939)/.044101);
       else if (hb < .655769) root=mix(.547578,.530930,(hb-.626040)/.029729);
       else if (hb < .682120) root=mix(.530930,.514645,(hb-.655769)/.026351);
       else if (hb < .703089) root=mix(.514645,.496593,(hb-.682120)/.020969);
       else root=mix(.496593,.486108,(hb-.703089)/.014288);
       float inset=root-vMapUv.x;
       if (inset > -.001 && inset < .019) {
         float rootBand=smoothstep(.395,.443,hb);
         diffuseColor.a*=mix(1.0,smoothstep(.001,.019,inset),rootBand);
       }
     }
   `;
   shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>',`
     // Retain a feathered silhouette, but discard pigment-free fringe before
     // it can shade or write depth. The stronger core stops scalp bleed.
     float rbCoverage=diffuseColor.a;
     float rbFootprint=min(.075,fwidth(rbCoverage)*.30);
     diffuseColor.rgb*=1.0-.12*(1.0-smoothstep(.12,.55,rbCoverage));
     diffuseColor.a = ${marko?'smoothstep(0.18-rbFootprint, 0.80, rbCoverage)':'smoothstep(0.065-rbFootprint*.48, 0.94, rbCoverage)'};
     ${fringe}
     #include <alphatest_fragment>
   `);
 };
 material.customProgramCacheKey=()=>marko?'rocketbox-hair-card-coverage-v2':'rocketbox-hair-card-feather-v3';
 material.userData.rocketboxHairFinish=true;
 mesh.material=material;
 return true;
}
