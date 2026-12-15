import React, {Suspense, useEffect, useLayoutEffect, useMemo, useRef} from 'react'
import {useFrame, useLoader} from '@react-three/fiber'
import {AnimationMixer, Color, Float32BufferAttribute, MathUtils, Skeleton} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {clone as cloneRig} from 'three/addons/utils/SkeletonUtils.js'

import {makeHairCards} from './HairCards.js'
import {makeSeatedTea} from './tea-pose.js'

const setupLoader=loader=>loader.setMeshoptDecoder(MeshoptDecoder)
const aliasHair={wave:'sweep',bun:'tied',long:'bob'}
const aliasOutfit={knit:'sweater',shirt:'formal',hoodie:'sport',overalls:'home'}
const actionClips={movie:'watch_movie',cook:'cook',paint:'paint',game:'board_game',tea:'drink_tea'}
const white=new Color('white')
const asset=(manifest,file)=>`${import.meta.env.BASE_URL}models/${file}?v=${manifest.files?.[file]?.sha256?.slice(0,12) ?? manifest.schemaVersion}`

/* Broaden the torso through the fitted clothes and skin together; broaden only
   the lower head so neither the hairline nor the eyes move. */
function adultGeometry(source,jaw){
  const g=source.clone(),p=source.attributes.position, values=new Float32Array(p.count*3)
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
    const shoulder=MathUtils.smoothstep(y,1.14,1.36)*(1-MathUtils.smoothstep(y,1.43,1.51))*(1-MathUtils.smoothstep(Math.abs(x),.22,.39))
    const lowerFace=MathUtils.smoothstep(y,1.49,1.53)*(1-MathUtils.smoothstep(y,1.59,1.63))*MathUtils.smoothstep(z,.024,.094)
    values[3*i]=x*(1+.13*shoulder+(jaw ? .14*lowerFace : 0))
    values[3*i+1]=y
    values[3*i+2]=z
  }
  g.setAttribute('position',new Float32BufferAttribute(values,3))
  g.computeBoundingBox();g.computeBoundingSphere()
  return g
}

function skinFinish(mat,male){
  mat.roughness=.83
  mat.metalness=0
  mat.envMapIntensity=.25
  if('specularIntensity' in mat)mat.specularIntensity=.30
  mat.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vSkinRest;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvSkinRest = position;')
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nvarying vec3 vSkinRest;')
      .replace('#include <color_fragment>',`#include <color_fragment>
      ${male?`
      vec3 p = vSkinRest;
      float cheek = smoothstep(0.012,0.038,abs(p.x));
      float upper = mix(1.539,1.572,cheek);
      float band = smoothstep(1.488,1.526,p.y) * (1.0-smoothstep(upper,upper+0.013,p.y));
      float front = smoothstep(0.043,0.103,p.z);
      float points = step(0.72,fract(sin(dot(floor(p*2200.0),vec3(19.09,67.17,8.29)))*2321.13));
      diffuseColor.rgb *= mix(vec3(1.0),vec3(0.59,0.64,0.66),band*front*(0.39+0.22*points));
      ` : ''}
      // Socks follow the fitted skin and its toe deformers, avoiding slide or gaps.
      vec3 sockRest = vSkinRest;
      float sock = 1.0-smoothstep(0.113,0.115,sockRest.y);
      float rib = 0.92+0.08*sin((abs(sockRest.x)*1.30+sockRest.z)*730.0);
      float cuff = smoothstep(0.098,0.100,sockRest.y);
      float weave = 0.97+0.03*cos(sockRest.y*870.0)*cos(sockRest.z*760.0);
      vec3 oatmeal = mix(vec3(0.43,0.34,0.25),vec3(0.52,0.43,0.34),cuff);
      diffuseColor.rgb = mix(diffuseColor.rgb, oatmeal*mix(weave,rib,cuff),sock);
      `)
      .replace('#include <opaque_fragment>',`float grazing = 1.0-max(0.0,dot(normal,normalize(vViewPosition)));
      outgoingLight += diffuseColor.rgb * vec3(0.045,0.014,0.009) * grazing*grazing;
      #include <opaque_fragment>`)
  }
  mat.customProgramCacheKey=()=>male?'matte-skin-stubble-socks-v3':'matte-skin-socks-v3'
}

// Preserve texture contrast and cutout alpha, but replace the baked hue so
// light selections are visible even on originally dark MakeHuman atlases.
function dyeFinish(mat,slot){
  mat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      #ifdef USE_MAP
        vec4 dyedTexel = texture2D(map, vMapUv);
        float thread = dot(dyedTexel.rgb, vec3(0.2126,0.7152,0.0722));
        ${slot==='hair'
          ? 'float shade = 0.43 + 0.63 * pow(clamp(2.6 * thread, 0.0, 1.0), 0.47);'
          : 'float shade = 0.30 + 0.80 * sqrt(clamp(1.7 * thread, 0.0, 1.0));'}
        diffuseColor *= vec4(vec3(shade), dyedTexel.a);
      #endif
    `)
  }
  mat.customProgramCacheKey=()=>slot+'-dye-v2'
}

function pick(table,value,fallback){return Object.hasOwn(table,value)?table[value]:table[fallback]}

function buildActor(character,outfit,spec,style,outfitSpec,male){
  const scene=cloneRig(character.scene)
  const body=scene.getObjectByName(spec.bodyMesh)
  const bones=new Map(body.skeleton.bones.map(b=>[b.name,b]))
  const ownedMaterials=[],ownedGeometry=[],tints={skin:[],hair:[],clothes:[]}
  const defaultHair=scene.getObjectByName(spec.hairStyles[spec.default.hair].mesh)
  const defaultOutfit=scene.getObjectByName(spec.outfits[spec.default.outfit].mesh)
  defaultHair?.removeFromParent()
  defaultOutfit?.removeFromParent()
  const bind=(source,type)=>{
    const target=source.clone(true)
    target.traverse(o=>{
      if(!o.isSkinnedMesh)return
      const rig=o.skeleton
      const joints=rig.bones.map(b=>bones.get(b.name))
      if(joints.some(b=>!b))throw Error('Missing matching avatar joint for '+o.name)
      o.bind(new Skeleton(joints,rig.boneInverses),o.bindMatrix)
      if(male&&type==='clothes'){o.geometry=adultGeometry(o.geometry,false);ownedGeometry.push(o.geometry)}
    })
    body.parent.add(target)
    return target
  }
  bind(outfit.scene.getObjectByName(outfitSpec.mesh),'clothes')
  const {hair,depth}=makeHairCards(scene,bones.get('Head'),style,male)
  dyeFinish(hair.material,'hair')
  ownedMaterials.push(hair.material,depth);ownedGeometry.push(hair.geometry);tints.hair.push(hair.material)
  const fitted=outfit.scene.getObjectByName(outfitSpec.fittedSkinMesh)
  body.geometry=male?adultGeometry(fitted.geometry,true):fitted.geometry
  if(male)ownedGeometry.push(body.geometry)
  body.updateMorphTargets()
  const slots={skin:new Set(spec.skinColorSlots),clothes:new Set(outfitSpec.colorSlots)}
  scene.traverse(o=>{
    if(!o.isMesh)return
    o.castShadow=true
    o.receiveShadow=false
    if(o.isSkinnedMesh)o.frustumCulled=false
    const base=Array.isArray(o.material)?o.material:[o.material]
    const adjusted=base.map(m=>{
      const slot=Object.keys(slots).find(k=>slots[k].has(m.name))
      if(!slot)return m
      const copy=m.clone()
      ownedMaterials.push(copy);tints[slot].push(copy)
      if(slot==='skin')skinFinish(copy,male)
      if(slot==='clothes'){
        dyeFinish(copy,'clothes')
        copy.roughness=Math.max(copy.roughness,.89)
        copy.roughnessMap=null
        if('specularIntensity' in copy)copy.specularIntensity=.45
        if('sheen' in copy)copy.sheen*=.62
      }
      return copy
    })
    o.material=Array.isArray(o.material)?adjusted:adjusted[0]
  })
  return {scene,bones,tints,ownedMaterials,ownedGeometry,mixer:new AnimationMixer(scene)}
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

export function AnimatedAvatar({avatar={},activity='room',speaking=false,preview=false,manifest,position=[0,0,0],yaw=0,clip,phase,station,onReady}){
  const male=avatar?.gender==='male'||avatar?.gender==='man'
  const spec=manifest.characters[male?'man':'woman']
  const style=aliasHair[avatar?.hair]||avatar?.hair||spec.default.hair
  const outfitSpec=pick(spec.outfits,aliasOutfit[avatar?.outfit]||avatar?.outfit,spec.default.outfit)
  const [base,outfit]=useLoader(GLTFLoader,[spec.file,outfitSpec.file].map(f=>asset(manifest,f)),setupLoader)
  const actor=useMemo(()=>buildActor(base,outfit,spec,style,outfitSpec,male),[base,outfit,spec,style,outfitSpec,male])
  useEffect(()=>()=>{actor.mixer.stopAllAction();actor.mixer.uncacheRoot(actor.scene);actor.ownedMaterials.forEach(m=>m.dispose());actor.ownedGeometry.forEach(g=>g.dispose());actor.scene.traverse(o=>{if(o.isSkinnedMesh)o.skeleton.dispose()})},[actor])
  useEffect(()=>{
    const a=avatar||{}
    const tint=(hex,neutral,mix)=>new Color(hex||neutral).lerp(white,mix)
    const tone=tint(a.skin,'#edbe9f',.50)
    // The MakeHuman albedo is already warm. Reduce the saturation of the
    // tint, without compressing the brightness range of the skin swatches.
    tone.g=MathUtils.lerp(tone.g,tone.r,.18)
    tone.b=MathUtils.lerp(tone.b,tone.r,.24)
    for(const m of actor.tints.skin)m.color.copy(tone)
    for(const m of actor.tints.hair)m.color.copy(tint(a.hairColor,'#422921',.04))
    for(const m of actor.tints.clothes)m.color.copy(tint(a.clothes,'#b16d53',.08))
  },[actor,avatar?.skin,avatar?.hairColor,avatar?.clothes])
  const wanted=clip||(preview?'idle':actionClips[activity]||(speaking?'talk':'idle'))
  const active=useRef(null)
  useLayoutEffect(()=>{
    const name=manifest.animations.includes(wanted)?wanted:'idle'
    const source=name==='drink_tea' ? makeSeatedTea(base.animations) : base.animations.find(c=>c.name===name)
    if(!source)return
    const next=actor.mixer.clipAction(source)
    const previous=active.current
    if(previous?.next===next&&previous.station===station){
      if(Number.isFinite(phase)){next.time=MathUtils.clamp(phase,0,.999)*source.duration;actor.mixer.update(0)}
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
    active.current={actor,next,oldAction,station,fadeLeft:.22}
    actor.mixer.update(.001)
  },[actor,base,wanted,manifest,phase,station])
  useEffect(()=>{onReady?.()},[actor,onReady])
  useFrame((_,dt)=>{
    if(Number.isFinite(phase))return
    const step=Math.min(dt,.06)
    actor.mixer.update(step)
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
