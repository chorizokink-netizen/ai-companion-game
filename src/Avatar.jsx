import React, {Suspense, use, useEffect, useLayoutEffect, useMemo, useRef} from 'react'
import {useFrame, useLoader} from '@react-three/fiber'
import {AnimationMixer, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MathUtils, TextureLoader, MeshLambertMaterial, MeshBasicMaterial, Quaternion, Skeleton, Vector2, Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {clone as cloneRig} from 'three/addons/utils/SkeletonUtils.js'

import {makeSeatedTea} from './tea-pose.js'
import {makeMovieWatch} from './movie-pose.js'
import {eyePivots, finishEyeMaterial} from './EyeFinish.js'
import {applyFaceMotion, collectFaceBindings, createFaceMotion, replaceFittedSkin, restoreFaceBindings, sampleFaceBindings} from './faceMotion.js'
import {readSpeechLevel} from './ai/voice.js'
import {adultGeometry} from './male-profile.js'
import {readStartupAsset} from './startup-assets.js'
import {applyCallSurface,callFiberFinish,callSkinFinish,upperBodyGeometry} from './callAppearance.js'
import {attachEmotionMorphs,attachFaceMorphLayer} from './emotionMorphAssets.js'
import {visemeNames} from './ai/visemes.js'

const loadLod=()=>import('./avatar-lod.js')

const setupLoader=loader=>loader.setMeshoptDecoder(MeshoptDecoder)
const aliasHair={wave:'sweep',bun:'tied',long:'bob'}
const aliasOutfit={knit:'sweater',shirt:'formal',overalls:'home'}
const actionClips={movie:'watch_movie',cook:'cook',paint:'paint',game:'board_game',tea:'drink_tea'}
const white=new Color('white')
const breathAxis=new Vector3(1,0,0)
const callTiltAxis=new Vector3(0,0,1)
const callHandSample=new Vector3()
const asset=(manifest,file)=>`${import.meta.env.BASE_URL}models/${file}?v=${manifest.files?.[file]?.sha256?.slice(0,12) ?? manifest.schemaVersion}`

function skinFinish(mat,atlas){
  mat.roughness=atlas?.76:.61
  if(atlas)mat.defines={...mat.defines,CALL_SURFACE:1}
  mat.roughnessMap=null
  mat.metalness=0
  mat.envMapIntensity=.19
  if('specularIntensity' in mat)mat.specularIntensity=.29
  mat.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vSkinRest;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvSkinRest = position;')
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>
        varying vec3 vSkinRest;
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
      float sock = 1.0-smoothstep(0.113,0.115,p.y);
      /* CALL_SKIN_COLOR */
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
      float skinBlush = max(cheeks*0.52,hands*0.33);
      diffuseColor.rgb *= mix(vec3(1.0),vec3(1.11,0.86,0.87),skinBlush)*(1.0-0.043*pore);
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
      roughnessFactor = clamp(roughnessFactor-0.07*nose+0.04*skinBlush+0.024*pore,0.50,0.76);
      /* CALL_SKIN_ROUGH */
      `)
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      #ifndef AVATAR_DISTANT
      // Surface-gradient bump in view space, attached to rest positions through skinning.
      vec3 dpdx=dFdx(-vViewPosition), dpdy=dFdy(-vViewPosition);
      vec3 rx=cross(dpdy,normal), ry=cross(normal,dpdx);
      float det=dot(dpdx,rx);
      vec2 dh=vec2(dFdx(pore),dFdy(pore))*(-0.00006);
      /* CALL_SKIN_DEPTH */
      vec3 gradient=rx*dh.x+ry*dh.y;
      normal=normalize(normal-sign(det)*gradient/max(abs(det),1e-10));
      #endif
      `)
      .replace('#include <opaque_fragment>',`float grazing = 1.0-max(0.0,dot(normal,normalize(vViewPosition)));
      // Approximate shallow red diffusion from the received light, not emission.
      outgoingLight += (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse)
                     * vec3(0.18,0.060,0.029) * (grazing*grazing+skinBlush*0.25) * (1.0-sock);
      #include <opaque_fragment>`)
    if(atlas)callSkinFinish(shader,atlas)
  }
  mat.customProgramCacheKey=()=>atlas?'skin-call-v25':'skin-pores-diffusion-v6'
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
function hairFinish(mat,edge=false,fastLighting=false){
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
        #endif
      `)
      .replace('#include <alphatest_fragment>',edge?`
        // Core coverage was written into depth by the opaque pass. Only
        // draw the soft rim here and leave depth unchanged for other rims.
        if (diffuseColor.a <= 0.016 || diffuseColor.a >= 0.62) discard;
        diffuseColor.a = smoothstep(0.016, 0.62, diffuseColor.a);
      `:`#include <alphatest_fragment>`)
    if(!fastLighting)shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>',`
        #include <lights_fragment_end>
        reflectedLight.directSpecular *= .28;
        reflectedLight.indirectSpecular *= .22;
      `)
  }
  mat.customProgramCacheKey=()=> `hair-pigment-v9-${edge?'edge':'core'}-${fastLighting?'fast':'full'}`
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

function pick(table,value,fallback){return Object.hasOwn(table,value)?table[value]:table[fallback]}

function buildActor(character,outfit,spec,style,outfitSpec,male,groom,fastLighting,firstPass,inCall,portrait,leanCall){
  const scene=cloneRig(character.scene)
  const body=scene.getObjectByName(spec.bodyMesh)
  const bones=new Map(body.skeleton.bones.map(b=>[b.name,b]))
  const ownedMaterials=[],ownedGeometry=[],tints={skin:[],hair:[],clothes:[]}
  const gaze={value:new Vector2()}, atlas=portrait?.texture?{value:portrait.texture}:null
  const surface=mat=>fastLighting?new (firstPass?MeshBasicMaterial:MeshLambertMaterial)({
    map:mat.map,color:mat.color,side:mat.side,alphaMap:mat.alphaMap,
    alphaTest:mat.alphaTest,opacity:mat.opacity,transparent:mat.transparent
  }):mat.clone()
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
      if(inCall&&type==='clothes'&&portrait?.surface){
        const edited=applyCallSurface(o.geometry,portrait.surface[male?'Outfit_M_sport:1':'Outfit_F_sport'])
        if(edited!==o.geometry){o.geometry=edited;ownedGeometry.push(edited)}
      }
      if(male&&type==='clothes'){o.geometry=adultGeometry(o.geometry);ownedGeometry.push(o.geometry)}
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
    const mat=surface(node.material)
    // Keep an opaque depth-writing core for interleaved cards, then blend
    // the partial coverage separately, even on iPhones without MSAA.
    mat.alphaToCoverage=false
    mat.alphaTest=firstPass?.35:leanCall?.47:.62
    node.material=mat
    node.frustumCulled=false
    if(!firstPass)hairFinish(mat,false,fastLighting)
    ownedMaterials.push(mat);tints.hair.push(mat)
    // At the last-resort mobile tier keep the core hair cards, model and
    // animation, but omit the extra transparent hair passes.
    if(firstPass||leanCall)continue
    const edge=mat.clone()
    edge.transparent=true
    edge.depthWrite=false
    edge.alphaTest=0
    edge.forceSinglePass=true
    const feather=new Mesh(node.geometry,edge)
    feather.name=node.name+'_Feather'
    feather.frustumCulled=false
    node.add(feather)
    hairFinish(edge,true,fastLighting)
    ownedMaterials.push(edge);tints.hair.push(edge)
    const fringe=portrait?.surface?.groom
    if(inCall&&fringe?.style===style&&fringe.indices?.length){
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
  if(inCall&&portrait)scene.traverse(o=>{
    if(!o.isSkinnedMesh)return
    const base=o.geometry, key=o===body?(male?'Skin_M_sport':'Skin_F_sport'):o.name
    const sculpt=applyCallSurface(base,portrait.surface?.[key],o.morphTargetDictionary)
    if(sculpt!==base)ownedGeometry.push(sculpt)
    // Preserve the wrist and hand in the rest geometry for the call greeting.
    const shaped=upperBodyGeometry(sculpt,.86)
    if(shaped!==sculpt)ownedGeometry.push(shaped)
    o.geometry=shaped
  })
  const slots={skin:new Set(spec.skinColorSlots),clothes:new Set(outfitSpec.colorSlots)}
  scene.traverse(o=>{
    if(!o.isMesh)return
    o.castShadow=o.name!=='Male_Beard_V6'&&!o.name.startsWith('Hair_')
    o.receiveShadow=false
    if(o.isSkinnedMesh)o.frustumCulled=false
    if(tints.hair.includes(o.material))return
    const base=Array.isArray(o.material)?o.material:[o.material]
    const adjusted=base.map(m=>{
      if(atlas&&!leanCall&&/(Brows|Lashes)$/.test(o.name)){
        const detail=callFiberFinish(m,atlas,o.name.endsWith('Brows'),!male,portrait.brow)
        ownedMaterials.push(detail);return detail
      }
      if(!leanCall&&(!fastLighting||inCall&&!firstPass)&&m.name===(male?'Eyes_Male':'Eyes_Female')){
        const detail=finishEyeMaterial(m,male,gaze,eyePivots(o.geometry))
        ownedMaterials.push(detail)
        return detail
      }
      const slot=Object.keys(slots).find(k=>slots[k].has(m.name))
      if(!slot&&!fastLighting)return m
      const copy=surface(m)
      ownedMaterials.push(copy);if(slot)tints[slot].push(copy)
      if(slot==='skin'&&!fastLighting)skinFinish(copy,atlas)
      if(slot==='clothes'&&fastLighting&&!firstPass)dyeFinish(copy)
      if(slot==='clothes'&&!fastLighting){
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
  performance.mark('tykho:avatar-assembled')
  const face=createFaceMotion(), bindings=collectFaceBindings(scene)
  const chest=bones.get('Chest'), chestBase=new Quaternion(), offset=new Quaternion()
  const head=bones.get('Head'), headBase=new Quaternion()
  if(chest)chestBase.copy(chest.quaternion)
  if(head)headBase.copy(head.quaternion)
  scene.userData.companionFace=face.state
  const names=Object.fromEntries(visemeNames.map(k=>[k,'Viseme_'+k]))
  const viseme=portrait?.visemes?attachFaceMorphLayer(scene,portrait.visemes.scene,male,'FaceVisemes',names):null
  const emotion=portrait?.expressions?attachEmotionMorphs(scene,portrait.expressions.scene,male):null
  return {viseme,emotion,scene,bones,tints,ownedMaterials,ownedGeometry,skeletons,lod:new Map(),
    mixer:new AnimationMixer(scene),face,bindings,gaze,chest,chestBase,head,headBase,offset}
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
        parsedFiles.set(file,readStartupAsset(file).then(bytes=>avatarLoader.parseAsync(bytes,new URL('.',new URL(file,document.baseURI)).href)).catch(error=>{
          parsedFiles.delete(file)
          throw error
        }))
      }
      return parsedFiles.get(file)
    })).then(values=>{performance.mark('tykho:avatar-assets-ready');return values}).catch(error=>{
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

const portraits=new Map(), portraitTextures=new TextureLoader()
function readPortrait(manifest,male){
  const c=manifest.call, gender=male?'man':'woman'
  if(!c)return Promise.resolve(null)
  const key=asset(manifest,c.faceAtlas[gender])
  if(!portraits.has(key)){
    const tex=f=>f?portraitTextures.loadAsync(asset(manifest,f)).then(t=>{t.flipY=false;return t}).catch(()=>null):null
    const model=f=>f?avatarLoader.loadAsync(asset(manifest,f)).catch(()=>null):null
    const data=f=>f?fetch(asset(manifest,f)).then(x=>x.ok?x.json():null).catch(()=>null):null
    portraits.set(key,Promise.all([tex(c.faceAtlas[gender]),tex(male?c.browFibres:null),data(c.surface?.[gender]),model(c.visemes),model(c.expressions),model(c.motion)])
      .then(([texture,brow,surface,visemes,expressions,motions])=>({texture,brow,surface,visemes,expressions,motions})))
  }
  return portraits.get(key)
}

export function AnimatedAvatar({avatar={},activity='room',speaking=false,preview=false,manifest,position=[0,0,0],yaw=0,clip,phase,station,greeting=false,onReady,lowDetail=false,fastLighting=false,firstPass=false,call,leanCall=false}){
  const {male,spec,style,outfitSpec,files}=avatarAssets(manifest,avatar)
  const [base,outfit,groom]=use(readAvatarFiles(files))
  const inCall=Boolean(call)
  const [detail,setDetail]=React.useState(null)
  useEffect(()=>{
    if(!inCall||firstPass)return
    let cancelled=false
    readPortrait(manifest,male).then(value=>{if(!cancelled)setDetail(value)}).catch(()=>{})
    return()=>{cancelled=true}
  },[manifest,male,inCall,firstPass])
  const actor=useMemo(()=>buildActor(base,outfit,spec,style,outfitSpec,male,groom,fastLighting,firstPass,inCall,detail,leanCall),[base,outfit,groom,spec,style,outfitSpec,male,fastLighting,firstPass,inCall,detail,leanCall])
  const mouthWeights=useMemo(()=>Object.fromEntries(visemeNames.map(k=>[k,0])),[])
  useEffect(()=>()=>{actor.mixer.stopAllAction();actor.mixer.uncacheRoot(actor.scene);actor.viseme?.dispose();actor.emotion?.dispose();actor.ownedMaterials.forEach(m=>m.dispose());actor.ownedGeometry.forEach(g=>g.dispose());actor.skeletons.forEach(skeleton=>skeleton.dispose())},[actor])
  useEffect(()=>{
    if(!lowDetail)return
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
  },[actor,lowDetail])
  useEffect(()=>{
    const a=avatar||{}
    const tint=(hex,neutral,mix)=>new Color(hex||neutral).lerp(white,mix)
    const tone=tint(a.skin,'#edbe9f',.50)
    // The MakeHuman albedo is already warm. Reduce the saturation of the
    // tint, without compressing the brightness range of the skin swatches.
    tone.g=MathUtils.lerp(tone.g,tone.r,.18)
    tone.b=MathUtils.lerp(tone.b,tone.r,.24)
    for(const m of actor.tints.skin)m.color.copy(tone)
    for(const m of actor.tints.hair)m.color.set(a.hairColor||'#422921')
    for(const m of actor.tints.clothes)m.color.copy(tint(a.clothes,'#b16d53',.08))
  },[actor,avatar?.skin,avatar?.hairColor,avatar?.clothes])
  const wanted=clip||(preview?'idle':actionClips[activity]||(speaking?'talk':'idle'))
  const active=useRef(null), reducedMotion=useRef(false)
  useEffect(()=>{
    const preference=window.matchMedia('(prefers-reduced-motion: reduce)')
    const update=()=>{reducedMotion.current=preference.matches}
    update()
    preference.addEventListener?.('change',update)
    return()=>preference.removeEventListener?.('change',update)
  },[])
  useLayoutEffect(()=>{if(greeting)actor.face.greet()},[actor,greeting])
  useLayoutEffect(()=>{
    const name=manifest.animations.includes(wanted)?wanted:'idle'
    const assetClip=(inCall&&name==='idle'?detail?.motions?.animations.find(c=>c.name==='call_listen'):null)??base.animations.find(c=>c.name===name)
    const source=name==='drink_tea'?makeSeatedTea(base.animations):name==='watch_movie'?makeMovieWatch(assetClip):assetClip
    if(!source)return
    restoreFaceBindings(actor.bindings)
    if(actor.chest)actor.chest.quaternion.copy(actor.chestBase)
    const next=actor.mixer.clipAction(source)
    const previous=active.current
    if(previous?.next===next&&previous.station===station){
      if(Number.isFinite(phase)){next.time=MathUtils.clamp(phase,0,.999)*source.duration;actor.mixer.update(0)}
      sampleFaceBindings(actor.bindings)
      if(actor.chest)actor.chestBase.copy(actor.chest.quaternion)
      return
    }
    next.reset().setEffectiveWeight(1).setEffectiveTimeScale(1).play()
    const sameActor=previous?.actor===actor
    // Locations change instantly. Never blend a sitting pose into a different station.
    previous?.oldAction?.stop()
    const oldAction=sameActor&&previous.station===station?previous.next:null
    if(oldAction)next.crossFadeFrom(oldAction,.22,false)
    else if(sameActor&&previous.next!==next)previous.next.stop()
    if(Number.isFinite(phase))next.time=MathUtils.clamp(phase,0,.999)*source.duration
    else if(inCall&&name==='wave'){
      next.time=!sameActor&&previous?.next.getClip()===source?previous.next.time:.47
      next.setEffectiveTimeScale(1.25)
    }
    active.current={actor,next,oldAction,station,fadeLeft:.22}
    actor.mixer.update(.001)
    sampleFaceBindings(actor.bindings)
    if(actor.chest)actor.chestBase.copy(actor.chest.quaternion)
  },[actor,base,wanted,manifest,phase,station,inCall,detail])
  useEffect(()=>{onReady?.()},[actor,onReady])
  useFrame(({gl,camera},dt)=>{
    if(Number.isFinite(phase))return
    if(call?.greeting&&wanted==='wave'&&active.current?.actor===actor&&!gl.domElement.__callWaveQueued){
      gl.domElement.__callWaveQueued=true
      requestAnimationFrame(()=> {
        if(gl.domElement.isConnected)performance.mark('tykho:wave-first-frame')
      })
    }
    const step=Math.min(dt,call?.greeting ? .15 : .06)
    restoreFaceBindings(actor.bindings)
    if(actor.chest)actor.chest.quaternion.copy(actor.chestBase)
    if(call&&actor.head)actor.head.quaternion.copy(actor.headBase)
    actor.mixer.update(step)
    sampleFaceBindings(actor.bindings)
    if(call?.greeting&&wanted==='wave'&&!gl.domElement.__callHandDrawn&&(active.current?.next.time??0)>.92){
      const hand=actor.bones.get('R_Hand')
      if(hand){
        hand.getWorldPosition(callHandSample).project(camera)
        if(Math.abs(callHandSample.x)<.90&&callHandSample.y>-.25&&callHandSample.y<.85){
          gl.domElement.__callHandDrawn=true
          requestAnimationFrame(()=>{
            if(gl.domElement.isConnected)performance.mark('tykho:wave-hand-visible')
          })
        }
      }
    }
    if(call?.greeting&&wanted==='wave'&&(active.current?.next.time??0)>3.06&&!gl.domElement.__callWaveEnded){
      gl.domElement.__callWaveEnded=true
      requestAnimationFrame(()=>{if(gl.domElement.isConnected)call.onWaveComplete?.()})
    }
    const motion=actor.face.step(dt,readSpeechLevel(),reducedMotion.current,call)
    const timed=call?.visemeRef?.current
    const map=id=>id==='SIL'?'Rest':visemeNames.includes(id)?id:'Rest'
    let actual=null
    if(timed!=null&&actor.viseme?.mapped.Body){
      actual=typeof timed==='string'?{from:map(timed),to:map(timed),mix:1}:{from:map(timed.from),to:map(timed.to),mix:MathUtils.clamp(Number(timed.mix)||0,0,1)}
      for(const id of visemeNames)mouthWeights[id]=0
      mouthWeights[actual.from]+=1-actual.mix;mouthWeights[actual.to]+=actual.mix
      actor.viseme.set(mouthWeights)
      motion.open=motion.wide=motion.round=0
    }else{
      for(const id of visemeNames)mouthWeights[id]=0
      actor.viseme?.set(mouthWeights)
    }
    const expression=call?.emotion
    actor.emotion?.set({joy:expression==='happy'?.17:0,thought:expression==='thoughtful'?.14:0,shySmile:expression==='warm'?.14:0,sadness:expression==='concerned'?.12:0})
    applyFaceMotion(actor.bindings,motion,speaking||Boolean(actual),wanted==='talk',greeting,Boolean(call))
    actor.gaze.value.set(motion.gazeX,motion.gazeY)
    if(call&&actor.head){
      actor.headBase.copy(actor.head.quaternion)
      actor.head.quaternion.multiply(actor.offset.setFromAxisAngle(breathAxis,motion.nod))
      actor.head.quaternion.multiply(actor.offset.setFromAxisAngle(callTiltAxis,motion.tilt))
    }
    if(import.meta.env.MODE==='review'&&call){
      // Probe the applied GLTF influences, not a UI speaking state or a mock CSS transform.
      // Keep diagnostic samples off the DOM so the review build does not
      // invalidate style or compositing on each animation tick.
      const probe=gl.domElement.__callMouthProbe ??= {open:0,source:'idle'}
      let peak=0
      for(const [weights,keys] of actor.bindings)for(const [index,channel] of keys)
        if(channel==='open')peak=Math.max(peak,weights[index])
      probe.open=peak
      probe.rigReady=Boolean(actor.viseme?.mapped.Body)
      probe.source=actual?'viseme':motion.source
      probe.viseme=actual?.to??null
      if(actual)probe.open=mouthWeights.A*.65+mouthWeights.E*.35+mouthWeights.I*.22+mouthWeights.O*.48+mouthWeights.U*.32
    }
    if(actor.chest){
      actor.chestBase.copy(actor.chest.quaternion)
      if(wanted==='idle')actor.chest.quaternion.multiply(actor.offset.setFromAxisAngle(breathAxis,-.008*motion.breath))
    }
    const a=active.current
    if(a?.oldAction&&(a.fadeLeft-=step)<=0){a.oldAction.stop();a.oldAction=null}
  })
  const propName=manifest.interactionProps?.meshesByClip[wanted]
  return <group position={position} rotation-y={yaw}>
    <primitive object={actor.scene} dispose={null}/>
    {propName&&<Suspense fallback={null}><HeldProp manifest={manifest} name={propName} bone={actor.bones.get(manifest.interactionProps.gripBone)}/></Suspense>}
  </group>
}
export default AnimatedAvatar
