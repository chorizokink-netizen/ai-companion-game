import React, {Component, Suspense, use, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {useFrame, useLoader} from '@react-three/fiber'
import {AnimationMixer, AnimationUtils, BufferGeometry, Float32BufferAttribute, LoopOnce, Color, DoubleSide, Mesh, MeshBasicMaterial, MathUtils, Quaternion, Skeleton, Vector2, Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {clone as cloneRig} from 'three/addons/utils/SkeletonUtils.js'

import {makeSeatedTea} from './tea-pose.js'
import {makeMovieWatch} from './movie-pose.js'
import {eyePivots, finishEyeMaterial} from './EyeFinish.js'
import {applyFaceMotion, collectFaceBindings, createFaceMotion, replaceFittedSkin, restoreFaceBindings, sampleFaceBindings} from './faceMotion.js'
import {readSpeechLevel} from './ai/voice.js'
import {adultGeometry} from './male-profile.js'
import {loadMaleAgeMap,maleAgeUniforms,stockAgeBeard,stockAgeHair,stockAgeSkin} from './maleAgeFinish.js'
import ActivitySet from './ActivitySet.jsx'
import {useLifeJourney} from './useLifeJourney.js'
import {createEmotionBlend,emotionLook,gestureFor} from './lifeConversation.js'
import {attachEmotionMorphs,attachFaceMorphLayer} from './emotionMorphAssets.js'
import {callGaze,reactionEmotion} from './callPresence.js'
import {applyCallSurface,callFiberFinish,callSkinFinish,upperBodyGeometry} from './callAppearance.js'
import {createVisemeClock,visemeNames} from './ai/visemes.js'
import {readSpeechVisemes} from './ai/voice.js'
import {attachCustomizationMorphs} from './customizationMorphAssets.js'
import {createAvatarHeight} from './avatarHeight.js'
import {physiqueFullness,skinTone,usesAppearanceCarrier} from './avatarCustomization.js'
import {applyPhysiqueGeometry} from './avatar-physique.js'
import TravelContacts from './TravelContacts.jsx'

const latestReview=import.meta.env.VITE_V22_REVIEW==='1'||import.meta.env.VITE_V21_REVIEW==='1'
const loadLod=()=>import('./avatar-lod.js')
class OptionalActivity extends Component{
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  render(){return this.state.failed?null:this.props.children}
}

const setupLoader=loader=>loader.setMeshoptDecoder(MeshoptDecoder)
const aliasHair={wave:'sweep',bun:'tied',long:'bob'}
const aliasOutfit={knit:'sweater',shirt:'formal',overalls:'home'}
const actionClips={movie:'watch_movie',cook:'cook',paint:'paint',game:'board_game',tea:'drink_tea'}
const white=new Color('white')
const breathAxis=new Vector3(1,0,0)
const asset=(manifest,file)=>`${import.meta.env.BASE_URL}models/${file}?v=${manifest.files?.[file]?.sha256?.slice(0,12) ?? manifest.schemaVersion}`

function skinFinish(mat,male,ageDetail,stockAge,callAtlas){
  mat.roughness=callAtlas?.76:male?.71:.66
  mat.roughnessMap=null
  mat.metalness=0
  mat.envMapIntensity=.19
  if(callAtlas)mat.defines={...mat.defines,CALL_SURFACE:1}
  if('specularIntensity' in mat)mat.specularIntensity=callAtlas?.13:.18
  mat.onBeforeCompile=shader=>{
    shader.uniforms.avatarAgeDetail=ageDetail
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vSkinRest;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvSkinRest = position;')
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>
        varying vec3 vSkinRest;
        uniform float avatarAgeDetail;
        float creaseLine(float delta,float spread){
          return 1.0-smoothstep(.15,1.30,abs(delta)/spread);
        }
        float skinHash(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p,p.yzx+33.33);
          return fract((p.x+p.y)*p.z);
        }
        float skinPore(vec3 p) {
          vec3 q = p*680.0;
          float footprint = max(length(dFdx(q)),length(dFdy(q)));
          if (footprint>=0.93) return 0.0;
          vec3 f = fract(q)-0.5;
          float seed = skinHash(floor(q));
          f -= (seed-0.5)*vec3(0.35,-0.23,0.28);
          return (1.0-smoothstep(0.04,0.36,length(f))) * (0.50+seed*0.50)
            * (1.0-smoothstep(0.24,0.93,footprint));
        }
      `)
      .replace('#include <color_fragment>',`#include <color_fragment>
      vec3 p = vSkinRest;
      // Preserve the artist-authored map's fine variation without its baked
      // chroma or broad contrast fighting the player's chosen complexion.
      vec3 skinTexel = clamp(diffuseColor.rgb / max(diffuse, vec3(0.012)), 0.0, 1.0);
      float skinGrain = dot(skinTexel, vec3(0.2126,0.7152,0.0722));
      // Preserve restrained local chroma from the Blender skin instead of
      // replacing all complexion detail with one flat, gray diffuse color.
      vec3 localHue=clamp(skinTexel/max(skinGrain,.085),vec3(.84),vec3(1.16));
      diffuseColor.rgb=diffuse*(.952+.138*skinGrain)*mix(vec3(1.),localHue,.18);
      // Preserve localized vermilion instead of painting the lips skin-colored.
      float mouthY=${male?'1.5609':'1.5700'};
      ${male?`
      // The opaque male skin atlas carries Blender's inverse vermilion mask
      // in alpha without changing any RGB texels. It follows the original UV
      // loops rather than tinting a horizontal band over the whole mouth.
      float vermilion=1.0-diffuseColor.a;
      diffuseColor.rgb*=mix(vec3(1.),vec3(.97,.49,.59),.87*vermilion);
      diffuseColor.a=1.0;
      `:`
      float lipRegion=(1.0-smoothstep(.004,.014,abs(p.y-mouthY+.001)))
                      *(1.0-smoothstep(.020,.036,abs(p.x)))*smoothstep(.087,.117,p.z);
      float pigment=clamp(.65*(skinTexel.r/max(skinTexel.g,.035)-1.04),.2,.9);
      diffuseColor.rgb*=mix(vec3(1.),vec3(.79,.55,.57),lipRegion*(.41+.31*pigment));
      `}
      // Add slight self-shadow exactly on the Blender age-key paths,
      // not a separate face texture or an added mask over the whole cheek.
      if(avatarAgeDetail>.001){
        float ux=abs(p.x), eyeHeight=${male?'1.6332':'1.6325'};
        float foldAxis=.024+(.028-(p.y-mouthY))*.51;
        float foldGate=smoothstep(mouthY-.012,mouthY-.004,p.y)
                       *(1.0-smoothstep(mouthY+.027,mouthY+.039,p.y))*smoothstep(.106,.133,p.z);
        float fold=creaseLine(ux-foldAxis,.00255)*foldGate;
        float corner=smoothstep(.047,.052,ux)*(1.0-smoothstep(.067,.077,ux))*smoothstep(.082,.116,p.z);
        float t=ux-.047;
        float crow=(.59*creaseLine(p.y-(eyeHeight-.54*t-.0011),.0014)
                    +.75*creaseLine(p.y-(eyeHeight+.06*t+.0014),.0014)
                    +.59*creaseLine(p.y-(eyeHeight+.58*t-.0011),.0014))*corner;
        float trough=creaseLine(p.y-(eyeHeight-.0145+.12*(ux-.028)),.00185)
                     *smoothstep(.017,.023,ux)*(1.0-smoothstep(.042,.054,ux))*smoothstep(.091,.127,p.z);
        diffuseColor.rgb*=1.0-avatarAgeDetail*min(.29,${male?'.16':'.20'}*fold+.15*crow+.10*trough);
      }
      /* CALL_SKIN_COLOR */
      float sock = 1.0-smoothstep(0.113,0.115,p.y);
      #if defined(AVATAR_DISTANT) || defined(CALL_SURFACE)
      float pore = 0.0;
      #else
      float pore = skinPore(p)*(1.0-sock);
      #endif
      vec3 cheekD = (vec3(abs(p.x),p.y,p.z)-vec3(0.047,1.581,0.087))
                  / vec3(0.026,0.024,0.051);
      float cheeks = exp(-1.35*dot(cheekD,cheekD)) * smoothstep(0.016,0.057,p.z);
      float hands = smoothstep(0.425,0.535,abs(p.x)) *
                    smoothstep(0.91,1.0,p.y) * (1.0-smoothstep(1.18,1.24,p.y));
      vec3 noseD=(p-vec3(0.,1.602,.145))/vec3(.016,.018,.026);
      float noseFlush=exp(-dot(noseD,noseD)*1.45);
      float skinBlush = max(cheeks*.29,noseFlush*.22)+hands*.05;
      diffuseColor.rgb *= mix(vec3(1.0),vec3(1.13,0.90,0.91),skinBlush)*(1.0-0.043*pore);
      // Socks follow the fitted skin and its toe deformers, avoiding slide or gaps.
      #ifdef AVATAR_DISTANT
      float rib = 0.92, weave = 0.97;
      #else
      float rib = 0.92+0.08*sin((abs(p.x)*1.30+p.z)*730.0);
      float weave = 0.97+0.03*cos(p.y*870.0)*cos(p.z*760.0);
      #endif
      float cuff = smoothstep(0.098,0.100,p.y);
      vec3 oatmeal = mix(vec3(0.43,0.34,0.25),vec3(0.52,0.43,0.34),cuff);
      diffuseColor.rgb = mix(diffuseColor.rgb, oatmeal*mix(weave,rib,cuff),sock);
      `)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
      float nose = (1.0-smoothstep(0.01,0.037,abs(p.x))) *
                   smoothstep(1.54,1.58,p.y)*(1.0-smoothstep(1.61,1.64,p.y))*smoothstep(0.07,0.10,p.z);
      roughnessFactor = clamp(roughnessFactor-0.05*nose+0.05*skinBlush+0.024*pore,0.60,0.79);
      /* CALL_SKIN_ROUGH */
      `)
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      #ifndef AVATAR_DISTANT
      // Surface-gradient bump in view space, attached to rest positions through skinning.
      vec3 dpdx=dFdx(-vViewPosition), dpdy=dFdy(-vViewPosition);
      vec3 rx=cross(dpdy,normal), ry=cross(normal,dpdx);
      float det=dot(dpdx,rx);
      vec2 dh=vec2(dFdx(pore),dFdy(pore))*(-0.00006);
      /* V21_AGE_SURFACE */
      /* CALL_SKIN_DEPTH */
      vec3 gradient=rx*dh.x+ry*dh.y;
      normal=normalize(normal-sign(det)*gradient/max(abs(det),1e-10));
      #endif
      `)
      .replace('#include <opaque_fragment>',`float grazing = 1.0-max(0.0,dot(normal,normalize(vViewPosition)));
      // Approximate shallow red diffusion from the received light, not emission.
      outgoingLight += (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse)
                     * vec3(0.094,0.042,0.026) * (0.14+grazing*grazing+skinBlush*0.25) * (1.0-sock);
      #include <opaque_fragment>`)
    stockAgeSkin(shader,stockAge)
    if(callAtlas)callSkinFinish(shader,callAtlas)
  }
  mat.customProgramCacheKey=()=> 'skin-peach-diffusion-'+(male?'v21-man':'v17-woman')+(callAtlas?'-call-v25':'')
}

function homeFabricFinish(mat){
  // UV fold normals and seams are baked in the GLB. Add subdued cotton yarn
  // contrast in rest space so plain-shirt tint remains user editable.
  mat.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vClothRest;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvClothRest = position;')
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nvarying vec3 vClothRest;')
      .replace('#include <map_fragment>',`
        #ifdef USE_MAP
          vec4 clothTexel=texture2D(map,vMapUv);
          float seam=dot(clothTexel.rgb,vec3(0.2126,0.7152,0.0722));
          diffuseColor*=vec4(vec3(0.43+0.30*sqrt(clamp(1.4*seam,0.0,1.0))),clothTexel.a);
        #endif
        #ifndef AVATAR_DISTANT
        vec3 q = vClothRest*vec3(318.0,300.0,367.0);
        float blend = 1.0-smoothstep(0.26,0.87,length(fwidth(q)));
        float yarn = 0.0;
        if(blend>0.0) yarn = blend*cos(q.y*6.28318)*cos((q.x+q.z+sin(q.y*6.28318)*0.15)*6.28318);
        float slub = sin(q.y*0.53+sin(q.x*0.23+q.z*0.5)*1.5);
        diffuseColor.rgb *= 1.0 + yarn*0.043 + slub*0.026;
        #endif
      `)
  }
  mat.customProgramCacheKey=()=> 'home-cotton-v4'
}

// The Blender groom's atlas and vertex tint are achromatic. Keep the
// selected sRGB dye as the albedo; don't lift dark swatches toward white.
function hairFinish(mat,edge=false,stockAge=null,call=false,msaa=false){
  mat.roughness=.91
  mat.metalness=0
  mat.envMapIntensity=.22
  if('specularIntensity' in mat)mat.specularIntensity=.23
  if(mat.normalScale)mat.normalScale.multiplyScalar(.80)
  mat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <map_fragment>',`
        #ifdef USE_MAP
          vec4 strand = texture2D(map, vMapUv);
          float fiber = 0.62 + 0.68 * sqrt(clamp(strand.r, 0.0, 1.0));
          float brightDye = smoothstep(0.24, 0.62, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
          diffuseColor *= vec4(vec3(fiber * mix(1.0, 0.76, brightDye)), strand.a);
          ${call?'diffuseColor.a=pow(diffuseColor.a,.88);':''}
          /* V21_AGE_HAIR */
        #endif
      `)
      .replace('#include <alphatest_fragment>',edge?`
        // Core coverage was written into depth by the opaque pass. Only
        // draw the soft rim here and leave depth unchanged for other rims.
        if (diffuseColor.a <= 0.009 || diffuseColor.a >= 0.62) discard;
        diffuseColor.a = ${call?'smoothstep(.004, .565, diffuseColor.a)':'smoothstep(.009, .62, diffuseColor.a)'};
      `:`#include <alphatest_fragment>`)
      .replace('#include <lights_fragment_end>',`
        #include <lights_fragment_end>
        reflectedLight.directSpecular *= .28;
        reflectedLight.indirectSpecular *= .22;
      `)
    stockAgeHair(shader,stockAge)
  }
  mat.customProgramCacheKey=()=> (edge?'hair-pigment-v9-edge':'hair-pigment-v9-core')+(stockAge?'-v21-age':'')+(call?(msaa?'-call-msaa':'-call-feather'):'')
}

function dyeFinish(mat){
  mat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      #ifdef USE_MAP
        vec4 dyedTexel = texture2D(map, vMapUv);
        float thread = dot(dyedTexel.rgb, vec3(0.2126,0.7152,0.0722));
        float shade = 0.30 + 0.80 * sqrt(clamp(1.7 * thread, 0.0, 1.0));
        diffuseColor *= vec4(vec3(shade), dyedTexel.a);
      #endif
    `)
  }
  mat.customProgramCacheKey=()=> 'clothes-dye-v2'
}

// Keep the Blender atlas alpha and the skinned beard cage, but don't
// let its transparent micro-fibers produce a glossy highlight on the chin.
function stubbleFinish(source,stockAge){
  const mat=source.clone()
  mat.roughness=1
  mat.metalness=0
  mat.envMapIntensity=0
  mat.depthWrite=false
  if('specularIntensity' in mat)mat.specularIntensity=.045
  mat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      float mask=diffuseColor.a;
      diffuseColor.rgb=vec3(.035,.031,.028);
      /* V21_AGE_BEARD */
      diffuseColor.a=min(.40,1.05*mask);
    `)
    stockAgeBeard(shader,stockAge)
  }
  mat.customProgramCacheKey=()=> stockAge?'matte-stubble-v21-age':'matte-stubble-v18'
  return mat
}

function pick(table,value,fallback){return Object.hasOwn(table,value)?table[value]:table[fallback]}

function buildActor(character,outfit,spec,style,outfitSpec,male,groom,physique,callTexture,call=false,callSurface,callBrow){
  const scene=cloneRig(character.scene)
  const body=scene.getObjectByName(spec.bodyMesh)
  const bones=new Map(body.skeleton.bones.map(b=>[b.name,b]))
  const callAtlas=callTexture?{value:callTexture}:null
  const ownedMaterials=[],ownedGeometry=[],tints={skin:[],hair:[],clothes:[]}
  const gaze={value:new Vector2()}, ageDetail={value:0}, stockAge=male?maleAgeUniforms():null
  const fitPhysique=(o,outfit)=>{
    const fitted=applyPhysiqueGeometry(o.geometry,physique,male,outfit)
    if(fitted!==o.geometry){o.geometry=fitted;ownedGeometry.push(fitted)}
  }
  const defaultOutfit=scene.getObjectByName(spec.outfits[spec.default.outfit].mesh)
  defaultOutfit?.removeFromParent()
  const skeletons=new Set()
  const shareSkeleton=(joints,inverses)=>{
    for(const existing of skeletons){
      if(existing.bones.length===joints.length&&joints.every((bone,i)=>bone===existing.bones[i]&&inverses[i].equals(existing.boneInverses[i])))return existing
    }
    const skeleton=new Skeleton(joints,inverses)
    skeletons.add(skeleton)
    return skeleton
  }
  scene.traverse(o=>{
    if(o.isSkinnedMesh)o.skeleton=shareSkeleton(o.skeleton.bones,o.skeleton.boneInverses)
  })
  const bind=(source,type)=>{
    const target=source.clone(true)
    target.traverse(o=>{
      if(!o.isSkinnedMesh)return
      const rig=o.skeleton
      const joints=rig.bones.map(b=>bones.get(b.name))
      if(joints.some(b=>!b))throw Error('Missing matching avatar joint for '+o.name)
      o.bind(shareSkeleton(joints,rig.boneInverses),o.bindMatrix)
      if(call&&type==='clothes'){
        const key=male?'Outfit_M_sport:1':'Outfit_F_sport'
        const edited=applyCallSurface(o.geometry,callSurface?.[key])
        if(edited!==o.geometry){o.geometry=edited;ownedGeometry.push(edited)}
      }
      if(male&&type==='clothes'){o.geometry=adultGeometry(o.geometry);ownedGeometry.push(o.geometry)}
      if(type==='clothes')fitPhysique(o,outfitSpec.mesh)
    })
    body.parent.add(target)
    return target
  }
  bind(outfit.scene.getObjectByName(outfitSpec.mesh),'clothes')
  const hairMount=scene.getObjectByName(spec.runtimeHair)
  const activeHair=pick(spec.hairStyles,style,spec.default.hair).mesh
  if(groom)hairMount.add(groom.scene.getObjectByName(activeHair).clone(true))
  // Only the chosen style enters the scene graph and shadow pass.
  for(const node of [...hairMount.children]){
    if(node.name!==activeHair){node.removeFromParent();continue}
    const mat=node.material.clone()
    // Keep an opaque depth-writing core for interleaved cards, then blend
    // the partial coverage separately, even on iPhones without MSAA.
    mat.alphaToCoverage=false
    mat.alphaTest=.62
    // Depth-writing interior plus the continuous transparent hair rim.
    {
      const edge=mat.clone()
      edge.transparent=true
      edge.depthWrite=false
      edge.alphaTest=0
      edge.forceSinglePass=true
      const feather=new Mesh(node.geometry,edge)
      feather.name=node.name+'_Feather'
      feather.frustumCulled=false
      node.add(feather)
      hairFinish(edge,true,stockAge,call,false)
      ownedMaterials.push(edge);tints.hair.push(edge)
    }
    node.material=mat
    node.frustumCulled=false
    hairFinish(mat,false,stockAge,call)
    ownedMaterials.push(mat);tints.hair.push(mat)
    const fringe=callSurface?.groom
    if(call&&fringe?.style===style&&fringe.indices?.length){
      const shape=new BufferGeometry()
      shape.setAttribute('position',new Float32BufferAttribute(fringe.positions.map(v=>v/1e5),3))
      shape.setAttribute('uv',new Float32BufferAttribute(fringe.uv.map(v=>v/100),2))
      shape.setIndex(fringe.indices)
      const pigment=new MeshBasicMaterial({transparent:true,side:DoubleSide,depthWrite:false,forceSinglePass:true})
      pigment.onBeforeCompile=shader=>{
        shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 fringeUV;')
          .replace('#include <begin_vertex>','#include <begin_vertex>\nfringeUV=uv;')
        shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 fringeUV;')
          .replace('#include <color_fragment>',`#include <color_fragment>
            float side=abs(fringeUV.x-.5)*2.;
            float edge=clamp(fwidth(side)*.67,.09,.46);
            diffuseColor.a*=.62*(1.-smoothstep(.51-edge,.79+edge,side))
              *smoothstep(.02,.19,fringeUV.y)*(1.-smoothstep(.56,1.,fringeUV.y));
            diffuseColor.rgb*=.71+.20*(1.-fringeUV.y);
          `)
      }
      pigment.customProgramCacheKey=()=> 'fine-fringe-v25'
      const wisps=new Mesh(shape,pigment)
      wisps.name=node.name+'_FineFringe'
      wisps.frustumCulled=false
      node.add(wisps)
      ownedGeometry.push(shape);ownedMaterials.push(pigment);tints.hair.push(pigment)
    }


  }
  const fitted=outfit.scene.getObjectByName(outfitSpec.fittedSkinMesh)
  replaceFittedSkin(body,fitted,spec.facialMorphsByMesh[spec.bodyMesh])
  fitPhysique(body)
  if(call){
    scene.traverse(o=>{
      if(!o.isSkinnedMesh)return
      const key=o===body?(male?'Skin_M_sport':'Skin_F_sport'):o.name
      const edited=applyCallSurface(o.geometry,callSurface?.[key],o.morphTargetDictionary)
      if(edited!==o.geometry){o.geometry=edited;ownedGeometry.push(edited)}
      const arms=new Set(o.skeleton?.bones.flatMap((b,i)=>/^[LR]_(?:UpperArm|Forearm|Hand|Thumb|Index|Middle|Ring|Pinky)/.test(b.name)?[i]:[]))
      const upper=upperBodyGeometry(o.geometry,1.19,arms)
      if(upper!==o.geometry){o.geometry=upper;ownedGeometry.push(upper)}
    })
  }
  const slots={skin:new Set(spec.skinColorSlots),clothes:new Set(outfitSpec.colorSlots)}
  scene.traverse(o=>{
    if(!o.isMesh)return
    o.castShadow=o.name!=='Male_Beard_V6'&&!o.name.startsWith('Hair_')
    o.receiveShadow=false
    if(o.isSkinnedMesh)o.frustumCulled=false
    const base=Array.isArray(o.material)?o.material:[o.material]
    const adjusted=base.map(m=>{
      if(callAtlas&&/(Brows|Lashes)$/.test(o.name)){
        const detail=callFiberFinish(m,callAtlas,o.name.endsWith('Brows'),!male,callBrow)
        ownedMaterials.push(detail);return detail
      }
      if(m.name==='Beard_V6'){
        const detail=stubbleFinish(m,stockAge)
        if(call)detail.forceSinglePass=true
        ownedMaterials.push(detail)
        return detail
      }
      if(m.name===(male?'Eyes_Male':'Eyes_Female')){
        const detail=finishEyeMaterial(m,male,gaze,eyePivots(o.geometry),call)
        ownedMaterials.push(detail)
        return detail
      }
      const slot=Object.keys(slots).find(k=>slots[k].has(m.name))
      if(!slot)return m
      const copy=m.clone()
      ownedMaterials.push(copy);tints[slot].push(copy)
      if(slot==='skin')skinFinish(copy,male,ageDetail,stockAge,callAtlas)
      if(slot==='clothes'){
        if(outfitSpec.fittedSkinMesh.endsWith('_home'))homeFabricFinish(copy)
        else dyeFinish(copy)
        copy.roughness=Math.max(copy.roughness,.89)
        copy.roughnessMap=null
        if('specularIntensity' in copy)copy.specularIntensity=.45
        if('sheen' in copy)copy.sheen*=.62
      }
      return copy
    })
    o.material=Array.isArray(o.material)?adjusted:adjusted[0]
  })
  const face=createFaceMotion(), bindings=collectFaceBindings(scene)
  const chest=bones.get('Chest'), chestBase=new Quaternion(), offset=new Quaternion()
  if(chest)chestBase.copy(chest.quaternion)
  scene.userData.companionFace=face.state
  const actor={scene,bones,tints,ownedMaterials,ownedGeometry,skeletons,lod:new Map(),
    mixer:new AnimationMixer(scene),face,bindings,gaze,ageDetail,stockAge,chest,chestBase,offset}
  actor.heightRig=createAvatarHeight(actor)
  return actor
}

function HeldProp({manifest,name,bone}){
  const props=manifest.interactionProps
  const gltf=useLoader(GLTFLoader,asset(manifest,props.file),setupLoader)
  const node=useMemo(()=>gltf.scene.getObjectByName(name)?.clone(true),[gltf,name])
  useEffect(()=>{
    if(!bone||!node)return
    bone.add(node)
    return ()=>node.removeFromParent()
  },[bone,node])
  return null
}

function avatarAssets(manifest,avatar){
  const male=avatar?.gender==='male'||avatar?.gender==='man'
  const spec=manifest.characters[male?'man':'woman']
  const style=aliasHair[avatar?.hair]||avatar?.hair||spec.default.hair
  const outfitSpec=pick(spec.outfits,aliasOutfit[avatar?.outfit]||avatar?.outfit,spec.default.outfit)
  const hairFile=pick(spec.hairStyles,style,spec.default.hair).file
  const files=hairFile?[spec.file,outfitSpec.file,hairFile]:[spec.file,outfitSpec.file]
  return {male,spec,style,outfitSpec,files:files.map(f=>asset(manifest,f))}
}
// Cache each parsed file, not each selection tuple. Swapping the groom does
// not re-fetch or re-decode the body and wardrobe already in use.
const avatarLoader=setupLoader(new GLTFLoader())
const parsedFiles=new Map(), selections=new Map()
function readAvatarFiles(files){
  const key=files.join('\n')
  let pending=selections.get(key)
  if(!pending){
    pending=Promise.all(files.map(file=>{
      if(!parsedFiles.has(file)){
        parsedFiles.set(file,avatarLoader.loadAsync(file).catch(error=>{
          parsedFiles.delete(file)
          throw error
        }))
      }
      return parsedFiles.get(file)
    })).catch(error=>{
      selections.delete(key)
      throw error
    })
    selections.set(key,pending)
  }
  return pending
}
export function preloadAvatar(manifest,avatar){
  return readAvatarFiles(avatarAssets(manifest,avatar).files)
}

export function AnimatedAvatar({avatar={},activity='room',speaking=false,preview=false,manifest,position=[0,0,0],yaw=0,clip,phase,station,greeting=false,onReady,lowDetail=false,journey,travelling=false,pack,speechCue,reviewEmotion,reviewGesture,reviewFaceStill=false,teaScenery=false,faceEditor=false,petClip,seatedPet=false,petStill=false,petReplay=0,petClock,call=false,callTexture,callMotions,callVisemes,callReview,callSurface,callBrow,callBeat,onCallBeatEnd}){
  const {male,spec,style,outfitSpec,files}=avatarAssets(manifest,avatar)
  const [base,outfit,groom]=use(readAvatarFiles(files))
  const physique=call?undefined:avatar?.physique
  const actor=useMemo(()=>buildActor(base,outfit,spec,style,outfitSpec,male,groom,physique,callTexture,call,callSurface,callBrow),[base,outfit,groom,spec,style,outfitSpec,male,physique,callTexture,call,callSurface,callBrow])
  const file=manifest.customization?.faceFile
  const needsFace=faceEditor||usesAppearanceCarrier(avatar)
  const [custom,setCustom]=useState(null)
  useEffect(()=>{
    if(custom||!file||!needsFace)return
    let current=true
    readAvatarFiles([asset(manifest,file)]).then(([gltf])=>{if(current)setCustom(gltf)}).catch(()=>{})
    return ()=>{current=false}
  },[custom,file,manifest,needsFace])
  useEffect(()=>()=>{actor.mixer.stopAllAction();actor.mixer.uncacheRoot(actor.scene);actor.ownedMaterials.forEach(m=>m.dispose());actor.ownedGeometry.forEach(g=>g.dispose());actor.skeletons.forEach(skeleton=>skeleton.dispose())},[actor])
  useEffect(()=>{
    if(!lowDetail||pack||custom)return
    let cancelled=false
    const subtleDetail=[...actor.tints.skin,...actor.tints.clothes.filter(m=>m.customProgramCacheKey()==='home-cotton-v4')]
    const setDistant=value=>{
      for(const m of subtleDetail){
        if(value)m.defines={...m.defines,AVATAR_DISTANT:1}
        else delete m.defines.AVATAR_DISTANT
        m.needsUpdate=true
      }
    }
    setDistant(true)
    loadLod().then(async({avatarLodReady,makeAvatarLod})=>{
      await avatarLodReady
      if(cancelled)return
      actor.scene.traverse(o=>{
        if(!o.isSkinnedMesh)return
        let entry=actor.lod.get(o)
        if(!entry){
          const reduced=makeAvatarLod(o.geometry)
          entry={full:o.geometry,reduced}
          actor.lod.set(o,entry)
          if(reduced)actor.ownedGeometry.push(reduced)
        }
        if(entry.reduced)o.geometry=entry.reduced
      })
    }).catch(()=>{}) // Full geometry remains available when the optional WASM module cannot load.
    return ()=>{
      cancelled=true
      setDistant(false)
      for(const [mesh,entry] of actor.lod)mesh.geometry=entry.full
    }
  },[actor,lowDetail,pack,custom])
  useEffect(()=>{
    const a=avatar||{}
    const tint=(hex,neutral,mix)=>new Color(hex||neutral).lerp(white,mix)
    const hasStubble=male&&a.beard!=='shaved'
    const fiber=actor.scene.getObjectByName('Male_Beard_V6')
    if(fiber)fiber.visible=hasStubble
    for(const m of actor.tints.skin)m.color.set(skinTone(a.skin))
    for(const m of actor.tints.hair)m.color.set(a.hairColor||'#422921')
    for(const m of actor.tints.clothes)m.color.copy(tint(a.clothes,'#b16d53',.08))
  },[actor,male,avatar?.beard,avatar?.skin,avatar?.hairColor,avatar?.clothes])
  // A full forearm gesture is calibrated over neutral idle. Don't compound
  // it with the talk loop's own arm lift; the lips still follow speech.
  const neutralArms=clip==='talk'&&speechCue&&gestureFor(speechCue.emotion,speechCue.id,true)==='Chat_HandGesture'
  const wanted=(neutralArms?'idle':clip)||(preview?'idle':actionClips[activity]||(speaking?'talk':'idle'))
  const active=useRef(null), reducedMotion=useRef(false)
  const [motion,setMotion]=useState(null)
  const placement=useRef(null)
  const life=useLifeJourney({group:placement,actor,pack,male,journey,reducedMotion,active})
  const emotionControl=useRef(null), customControl=useRef(null), currentFace=useRef(null), blend=useMemo(createEmotionBlend,[actor])
  const gesture=useRef(null),visemeLayer=useRef(null)
  const silentClock=useMemo(()=>{
    const clock=createVisemeClock(speechCue?.text??'',speechCue?.lang)
    if(speaking)clock.start()
    return clock
  },[speechCue,speaking])
  const mouthWeights=useMemo(()=>Object.fromEntries(visemeNames.map(k=>[k,0])),[])
  const mouthNames=useMemo(()=>Object.fromEntries(visemeNames.map(k=>[k,'Viseme_'+k])),[])
  useEffect(()=>{
    if(!call||!callVisemes)return
    const layer=attachFaceMorphLayer(actor.scene,callVisemes.scene,male,'FaceVisemes',mouthNames)
    visemeLayer.current=layer
    return ()=>{visemeLayer.current=null;layer.dispose()}
  },[actor,call,callVisemes,male,mouthNames])
  const clipBank=useMemo(()=>new Map(),[actor,pack])
  const gazeTmp=useMemo(()=>({world:new Vector3(),from:new Vector3(),front:new Vector3(),up:new Vector3(),rotation:new Quaternion(),cross:new Vector3()}),[])
  currentFace.current={...avatar.face,fullness:physiqueFullness(avatar.physique)}
  // Initialize overlays on the original fitted mesh, after the distant LOD
  // has been restored. Unwind in reverse order when changing outfit or rig.
  useEffect(()=>{
    if(!placement.current)return
    const base=custom?attachCustomizationMorphs(actor.scene,custom.scene,male):null
    const expression=pack?attachEmotionMorphs(actor.scene,pack.scene,male):null
    customControl.current=base
    emotionControl.current=expression
    base?.set(currentFace.current)
    return ()=>{
      customControl.current=null
      emotionControl.current=null
      expression?.dispose()
      base?.dispose()
    }
  },[actor,custom,pack,male])
  useEffect(()=>{
    customControl.current?.set(currentFace.current)
    actor.ageDetail.value=male?0:Math.max(0,Number(avatar.face?.age)||0)
  },[actor,avatar.face,physique,male])
  // The age-only atlas is not requested for the default male or any female.
  const positiveMaleAge=male?Math.max(0,Math.min(1,Number(avatar.face?.age)||0)):0
  useEffect(()=>{
    const age=actor.stockAge, file=manifest.customization?.maleAgeTexture
    if(!age)return
    if(!file||positiveMaleAge<=0){age.amount.value=0;return}
    if(age.atlas.value){age.amount.value=positiveMaleAge;return}
    let current=true
    loadMaleAgeMap(asset(manifest,file)).then(texture=>{
      if(current){age.atlas.value=texture;age.amount.value=positiveMaleAge}
    }).catch(()=>{})
    return()=>{current=false}
  },[actor,positiveMaleAge,manifest])
  const activitySpec=seatedPet?null:manifest.activities?.[station]
  const activityMotion=motion?.name==='activity_'+station&&activitySpec?motion:null
  useEffect(()=>{
    const preference=window.matchMedia('(prefers-reduced-motion: reduce)')
    const update=()=>{reducedMotion.current=preference.matches}
    update()
    preference.addEventListener?.('change',update)
    return()=>preference.removeEventListener?.('change',update)
  },[])
  const beat=callReview?.beat??callBeat
  const beatName=beat?.name??beat
  const presenceClock=useRef(0),lastCompletedBeat=useRef(null)
  useLayoutEffect(()=>{if(greeting)actor.face.greet()},[actor,greeting])
  useLayoutEffect(()=>{
    if(travelling)return
    if(actor.holdTravelPose&&manifest.activities?.[station]&&!activityMotion)return
    const held=actor.holdTravelPose
    const name=manifest.animations.includes(wanted)?wanted:'idle'
    const assetClip=base.animations.find(c=>c.name===name)
    const callPose=callMotions?.animations.find(a=>a.name===('call_'+(beatName??(speaking?'speak':'listen'))))
    const source=callPose||petClip||activityMotion||(name==='drink_tea'?makeSeatedTea(base.animations):name==='watch_movie'?makeMovieWatch(assetClip):assetClip)
    if(!source)return
    actor.heightRig.restore()
    restoreFaceBindings(actor.bindings)
    if(actor.chest)actor.chest.quaternion.copy(actor.chestBase)
    const next=actor.mixer.clipAction(source)
    const previous=active.current
    if(held)life.clear()
    if(placement.current&&(journey||seatedPet)){placement.current.position.set(...position);placement.current.rotation.y=yaw}
    if(previous?.next===next&&previous.station===station){
      if(seatedPet){
        if(petStill||next.paused||previous.petReplay!==petReplay)next.time=0
        previous.petReplay=petReplay
        next.paused=petStill
        actor.mixer.update(0)
      }
      if(Number.isFinite(phase)){next.time=MathUtils.clamp(phase,0,.999)*source.duration;actor.mixer.update(0)}
      if(callPose){
        next.paused=Number.isFinite(callReview?.phase)
        if(next.paused){
          next.time=MathUtils.clamp(callReview.phase,0,.999)*source.duration
          actor.mixer.update(0)
        }
      }
      customControl.current?.restore()
      sampleFaceBindings(actor.bindings)
      if(actor.chest)actor.chestBase.copy(actor.chest.quaternion)
      actor.heightRig.apply(avatar.height,{station,moving:false})
      return
    }
    next.reset().setEffectiveWeight(1).setEffectiveTimeScale(1).play()
    if(callPose&&beatName){next.setLoop(LoopOnce,1);next.clampWhenFinished=true}
    const sameActor=previous?.actor===actor
    // The travel tracks already finish in the opening pose of the seated activity.
    previous?.oldAction?.stop()
    const oldAction=sameActor&&previous.station===station&&!activityMotion&&!Number.isFinite(phase)?previous.next:null
    if(oldAction&&!(callPose&&Number.isFinite(callReview?.phase)))next.crossFadeFrom(oldAction,.22,false)
    else if(sameActor&&previous.next!==next)previous.next.stop()
    if(Number.isFinite(phase))next.time=MathUtils.clamp(phase,0,.999)*source.duration
    if(callPose&&Number.isFinite(callReview?.phase))next.time=MathUtils.clamp(callReview.phase,0,.999)*source.duration
    next.paused=Boolean(seatedPet&&petStill||callPose&&Number.isFinite(callReview?.phase))
    active.current={actor,next,oldAction,station,fadeLeft:.22,petReplay}
    actor.mixer.update(.001)
    customControl.current?.restore()
    sampleFaceBindings(actor.bindings)
    if(actor.chest)actor.chestBase.copy(actor.chest.quaternion)
    actor.heightRig.apply(avatar.height,{station,moving:false})
  },[actor,base,wanted,manifest,phase,station,activityMotion,travelling,journey?.settled,petClip,seatedPet,petStill,petReplay,avatar.height,call,callMotions,callReview,speaking,beatName,beat])
  useEffect(()=>{onReady?.()},[actor,onReady])
  const auditAppearance=(node,blink)=>{
    node.dataset.customFace=customControl.current?'active':needsFace?'loading':'default'
    node.dataset.physique=physique??'standard'
    node.dataset.skinTone=skinTone(avatar.skin)
    node.dataset.beard=male?(avatar.beard==='shaved'?'shaved':'stubble'):'none'
    node.dataset.blink=blink.toFixed(3)
    node.dataset.faceIdentity=String(currentFace.current.identity??0)
    node.dataset.avatarHeight=String(avatar.height??175)
    if(latestReview){
      node.dataset.petActor=seatedPet?(petStill?'seated':'petting'):'none'
      node.dataset.petActorClip=seatedPet?(petClip?.name??'missing'):'none'
      node.dataset.maleAgeAmount=(actor.stockAge?.amount.value??0).toFixed(3)
    }
    if((latestReview||import.meta.env.VITE_V20_REVIEW==='1'||import.meta.env.VITE_V19_REVIEW==='1')){
      node.dataset.lipSlider=String(currentFace.current.lips??0)
      const body=actor.scene.getObjectByName(spec.bodyMesh)
      const influence=key=>body?.morphTargetInfluences?.[body?.morphTargetDictionary?.[key]]??0
      node.dataset.mouthShapes=['Mouth_Open','Mouth_Wide','Mouth_Round','Smile']
        .map(key=>influence(key).toFixed(4)).join(',')
      node.dataset.customWeights=[influence('CustomAge')-influence('CustomAgeNeg'),
        ...['CustomAgeLines','Identity1','Identity2','Identity3','Identity4'].map(influence)]
        .map(value=>value.toFixed(3)).join(',')
    }
  }
  useFrame(({camera,gl},dt)=>{
    if(Number.isFinite(phase)&&!reviewEmotion&&!reviewGesture){
      if((latestReview||import.meta.env.VITE_V20_REVIEW==='1'||import.meta.env.VITE_V19_REVIEW==='1')||import.meta.env.VITE_V18_REVIEW==='1'||import.meta.env.VITE_V17_REVIEW==='1'||import.meta.env.VITE_V16_REVIEW==='1'||import.meta.env.VITE_V15_REVIEW==='1')auditAppearance(gl.domElement,0)
      return
    }
    const step=Math.min(dt,call?.10:.06)
    actor.heightRig.restore()
    restoreFaceBindings(actor.bindings)
    if(actor.chest)actor.chest.quaternion.copy(actor.chestBase)
    const moving=life.frame(step,gl)
    if(!call&&!moving&&pack&&!reducedMotion.current){
      const id=reviewGesture?'review':speaking?speechCue?.id:null
      const nextName=reviewGesture??gestureFor(speechCue?.emotion,speechCue?.id,['room','preview'].includes(station))
      if(id!=null&&gesture.current?.id!==id){
        const previous=gesture.current?.action
        if(previous)previous.stop()
        let gc=clipBank.get(nextName)
        if(!gc){
          const source=pack.animations.find(c=>c.name===nextName)
          if(source){gc=AnimationUtils.makeClipAdditive(source.clone(),0);clipBank.set(nextName,gc)}
        }
        if(gc){
          const action=actor.mixer.clipAction(gc)
          action.reset().setLoop(LoopOnce,1).setEffectiveWeight(1).play()
          if(reviewGesture){action.setEffectiveTimeScale(0);action.time=nextName==='Chat_Nod'?.42:1.04}
          else action.fadeIn(.35)
          gesture.current={id,name:nextName,action,left:gc.duration}
        }
      }
    }
    const g=gesture.current
    if(g&&!reviewGesture){
      g.left-=step
      if(moving||(!speaking&&!reviewGesture)||g.left<=.35){
        if(!g.fading){g.action.fadeOut(.35);g.fading=.35}
        g.fading-=step
        if(g.fading<=0)g.action.stop()
      }
    }
    if(petClock&&active.current?.next&&Number.isFinite(petClock.current)){
      // Cat pose is evaluated earlier this frame. Sample the Blender hand
      // track at exactly that cycle position, including after any replay.
      const petAction=active.current.next
      petAction.time=petClock.current*petAction.getClip().duration
      petAction.paused=true
      if(import.meta.env.VITE_V22_REVIEW==='1')
        gl.domElement.dataset.petActorPhase=petClock.current.toFixed(3)
    }
    actor.mixer.update(step)
    customControl.current?.restore()
    sampleFaceBindings(actor.bindings)
    const motion=actor.face.step(dt,readSpeechLevel(),reducedMotion.current)
    const action=active.current?.next
    const actionPhase=action?action.time/action.getClip().duration:0
    if(callBeat?.id!=null&&!callReview?.beat&&actionPhase>=.99&&
      action?.getClip().name==='call_'+callBeat.name&&lastCompletedBeat.current!==callBeat.id){
      lastCompletedBeat.current=callBeat.id
      onCallBeatEnd?.(callBeat)
    }
    const wantedReaction=beatName&&actionPhase<.69?reactionEmotion(beatName):null
    const emotionTarget=reviewEmotion??(speaking&&!moving?speechCue?.emotion:wantedReaction)
    const weights=blend.step(emotionControl.current?emotionTarget:null,step)
    if(call&&speaking&&visemeLayer.current){
      emotionControl.current?.set({...weights,joy:weights.joy*.54,shySmile:weights.shySmile*.64,surprise:weights.surprise*.37,sadness:weights.sadness*.65})
    }else if(call&&beatName==='surprise'&&!reviewEmotion)emotionControl.current?.set({...weights,surprise:weights.surprise*.59})
    else emotionControl.current?.set(weights)
    // The Blender surprise key opens the jaw on its own. Leave room for
    // animated syllables, without stacking two full-open shapes.
    const jaw=1-.48*weights.surprise
    if(reviewEmotion||reviewFaceStill||callReview?.mouth||Number.isFinite(callReview?.phase)){
      motion.blinkLeft=motion.blinkRight=0
    }
    if(reviewEmotion)motion.smile=0 // Isolate the stock expression from the entrance greeting.
    const originalOpen=motion.open
    motion.open*=jaw
    let mouth
    if(call&&visemeLayer.current){
      const forced=callReview?.mouth
      mouth=forced?{from:forced,to:forced,mix:1}:speaking?(readSpeechVisemes()??silentClock.read()):null
      for(const id of visemeNames)mouthWeights[id]=0
      if(mouth){
        mouthWeights[mouth.from]+=1-mouth.mix
        mouthWeights[mouth.to]+=mouth.mix
      }else mouthWeights.Rest=1
      visemeLayer.current.set(mouthWeights)
      motion.open=motion.wide=motion.round=0
      motion.smile=forced?0:speaking?.02:Math.max(.073,motion.smile*.25)
    }
    applyFaceMotion(actor.bindings,motion,speaking||Boolean(call&&visemeLayer.current),wanted==='talk',greeting)
    motion.open=originalOpen
    const cueLook=emotionLook(weights)
    const blink=1-Math.max(motion.blinkLeft,motion.blinkRight)
    const sceneGaze=reviewEmotion?0:1-.74*cueLook.attention
    let towardCamera=0
    if(g?.name==='Chat_LookCamera'&&g.action.isRunning()&&!moving){
      // Emotive side/down glances take precedence over a momentary glance
      // at camera, while neutral/casual eye contact still behaves as before.
      const head=actor.bones.get('Head')
      head.getWorldPosition(gazeTmp.from)
      head.getWorldQuaternion(gazeTmp.rotation)
      gazeTmp.front.set(0,0,1).applyQuaternion(gazeTmp.rotation)
      gazeTmp.up.set(0,1,0).applyQuaternion(gazeTmp.rotation)
      gazeTmp.world.copy(camera.position).sub(gazeTmp.from).normalize()
      const yaw=Math.atan2(gazeTmp.cross.crossVectors(gazeTmp.front,gazeTmp.world).dot(gazeTmp.up),gazeTmp.front.dot(gazeTmp.world))
      towardCamera=MathUtils.clamp(yaw,-.45,.45)*.15*(1-cueLook.attention)
    }
    let away=false
    if(call){
      presenceClock.current+=step
      const head=actor.bones.get('Head')
      head.getWorldPosition(gazeTmp.from)
      head.getWorldQuaternion(gazeTmp.rotation).invert()
      gazeTmp.world.copy(camera.position).sub(gazeTmp.from).normalize().applyQuaternion(gazeTmp.rotation)
      const camYaw=MathUtils.clamp(Math.atan2(gazeTmp.world.x,gazeTmp.world.z),-.17,.17)
      const focus=callGaze(Number.isFinite(callReview?.phase)?callReview.phase*5.4:presenceClock.current,beatName,actionPhase)
      const strength=reducedMotion.current?.45:1
      actor.gaze.value.set((camYaw*.62+focus.x*strength)*blink,(-(male?.048:.018)+focus.y*strength)*blink)
      away=focus.away
    }else actor.gaze.value.set(motion.gazeX*sceneGaze+(cueLook.x+towardCamera)*blink,
      (motion.gazeY*sceneGaze+cueLook.y)*blink)
    if((latestReview||import.meta.env.VITE_V20_REVIEW==='1'||import.meta.env.VITE_V19_REVIEW==='1')||import.meta.env.VITE_V18_REVIEW==='1'||import.meta.env.VITE_V17_REVIEW==='1'||import.meta.env.VITE_V16_REVIEW==='1'||import.meta.env.VITE_V15_REVIEW==='1'||import.meta.env.VITE_V14_REVIEW==='1'||import.meta.env.VITE_V13_REVIEW==='1'||import.meta.env.VITE_V12_REVIEW==='1'){
      if((latestReview||import.meta.env.VITE_V20_REVIEW==='1'||import.meta.env.VITE_V19_REVIEW==='1')||import.meta.env.VITE_V18_REVIEW==='1'||import.meta.env.VITE_V17_REVIEW==='1'||import.meta.env.VITE_V16_REVIEW==='1'||import.meta.env.VITE_V15_REVIEW==='1'||import.meta.env.VITE_V14_REVIEW==='1')auditAppearance(gl.domElement,motion.blinkLeft)
      if(emotionTarget&&emotionControl.current){
        gl.domElement.dataset.lifeEmotion=emotionTarget+':'+weights[emotionTarget]?.toFixed(2)
        gl.domElement.dataset.lifeGaze=actor.gaze.value.toArray().map(n=>n.toFixed(3)).join(',')
      }
      if(g?.action.isScheduled())gl.domElement.dataset.lifeGesture=g.name+':'+g.action.time.toFixed(3)
    }
    if(call&&import.meta.env.VITE_V24_REVIEW==='1'){
      const d=gl.domElement.dataset
      d.callViseme=mouth?.to??'Rest'
      d.callVisemes=visemeLayer.current?.mapped.Body>0?'active':'loading'
      d.callMouthWeights=visemeNames.map(k=>mouthWeights[k].toFixed(3)).join(',')
      d.callSpeaking=String(speaking)
      d.callMotion=active.current?.next?.getClip().name??''
      d.callMotionTime=(active.current?.next?.time??0).toFixed(3)
      d.callTriangles=String(gl.info.render.triangles)
      d.callBlink=motion.blinkLeft.toFixed(3)
      d.callFocus=away?'away':'camera'
      d.callReaction=emotionTarget??'neutral'
    }
    if(actor.chest){
      actor.chestBase.copy(actor.chest.quaternion)
      if(wanted==='idle'&&!moving)actor.chest.quaternion.multiply(actor.offset.setFromAxisAngle(breathAxis,-.008*motion.breath))
    }
    const transfer=journey?.camera.current
    const heightStation=moving&&transfer?.kind==='sit'?transfer.to:station
    actor.heightRig.apply(avatar.height,{station:heightStation,moving})
    const a=active.current
    if(a?.oldAction&&(a.fadeLeft-=step)<=0){a.oldAction.stop();a.oldAction=null}
  },-1)
  const propName=!seatedPet&&!travelling&&!activitySpec&&manifest.interactionProps?.meshesByClip[wanted]
  return <><group ref={placement} position={position} rotation-y={yaw}>
    <primitive object={actor.scene} dispose={null}/>
    {activitySpec&&!travelling&&<OptionalActivity key={station}><Suspense fallback={null}><ActivitySet actor={actor} manifest={manifest} station={station} setMotion={setMotion} male={male} physique={physique} teaScenery={teaScenery}/></Suspense></OptionalActivity>}
    {propName&&<Suspense fallback={null}><HeldProp manifest={manifest} name={propName} bone={actor.bones.get(manifest.interactionProps.gripBone)}/></Suspense>}
  </group>{travelling&&<TravelContacts actor={actor}/>}</>
}
export default AnimatedAvatar
