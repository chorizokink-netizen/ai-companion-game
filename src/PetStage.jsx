import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {useFrame} from '@react-three/fiber'
import {AnimationMixer,LoopOnce,LoopRepeat} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {clone} from 'three/addons/utils/SkeletonUtils.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {catCoats,catReviewPose,catWalkSpeed,isSofaPet,petActions,petPose,petWalkPose} from './pet.js'

const catCache=new Map()
function loadCat(url){
  if(!catCache.has(url)){
    const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    catCache.set(url,loader.loadAsync(url).catch(error=>{catCache.delete(url);throw error}))
  }
  return catCache.get(url)
}
export function useCatAsset(url,retry,onStatus){
  const [state,setState]=useState(null)
  useEffect(()=>{
    if(!url){onStatus?.('idle');return}
    let current=true
    onStatus?.('loading')
    loadCat(url).then(model=>{
      if(!current)return
      setState({url,model,retry})
      onStatus?.('ready')
    }).catch(()=>{if(current)onStatus?.('error')})
    return ()=>{current=false}
  },[url,retry,onStatus])
  return url&&state?.url===url&&state.retry===retry?state.model:null
}
export function catHumanClip(asset,gender){
  return asset?.animations.find(a=>a.name==='pet_cat_'+(gender==='male'?'man':'woman'))
}
export default function PetStage({asset,coat,mode,replay,phase,visible=true,coatReview=false,petClock}){
  const root=useRef(null),active=useRef(null),distance=useRef(0),reduced=useRef(false)
  const coatNumber=catCoats.findIndex(c=>c.id===coat)
  const cat=useMemo(()=>{
    const scene=clone(asset.scene), materials=[],textures=[]
    scene.traverse(node=>{
      if(!node.isMesh)return
      if(node.isSkinnedMesh)node.frustumCulled=false
      const tint=m=>{
        if(m.name!=='Cat_Fur_V21'||!m.map)return m
        const local=m.clone(),map=m.map.clone()
        map.offset.x=m.map.offset.x+Math.max(0,coatNumber)/3
        map.updateMatrix()
        local.map=map
        materials.push(local);textures.push(map)
        return local
      }
      node.material=Array.isArray(node.material)?node.material.map(tint):tint(node.material)
    })
    let eyelids
    if((import.meta.env.VITE_V23_REVIEW==='1'||import.meta.env.VITE_V22_REVIEW==='1')){
      // Multi-material glTF weights animate each primitive below the mesh group.
      scene.getObjectByName('Cat_Details')?.traverse(part=>{
        const i=part.morphTargetDictionary?.Cat_Lids_Closed
        if(eyelids===undefined&&i!==undefined)eyelids={part,i}
      })
    }
    return {scene,mixer:new AnimationMixer(scene),materials,textures,ball:scene.getObjectByName('Cat_Ball'),eyelids}
  },[asset,coatNumber])
  useEffect(()=>()=>{cat.mixer.stopAllAction();cat.mixer.uncacheRoot(cat.scene)
    cat.materials.forEach(m=>m.dispose());cat.textures.forEach(t=>t.dispose())
    cat.scene.traverse(n=>{if(n.isSkinnedMesh)n.skeleton.dispose()})
  },[cat])
  useEffect(()=>{
    const media=window.matchMedia('(prefers-reduced-motion: reduce)')
    const update=()=>{reduced.current=media.matches}
    update();media.addEventListener?.('change',update)
    return ()=>media.removeEventListener?.('change',update)
  },[])
  const effective=mode==='ambient'?'walk':mode
  const clipName=petActions.find(a=>a.id===effective)?.clip??'cat_sleep'
  useLayoutEffect(()=>{
    const clip=asset.animations.find(a=>a.name===clipName)
    if(!clip)return
    const action=cat.mixer.clipAction(clip),old=active.current
    if(old?.cat!==cat)active.current=null
    if(old?.cat===cat&&old.action!==action){
      if(isSofaPet(old.mode)&&isSofaPet(effective)&&old.mode!=='pet'&&effective!=='pet')old.action.fadeOut(.22)
      else old.action.stop()
    }
    const once=effective==='sofa'||effective==='rub'
    action.reset().setLoop(once?LoopOnce:LoopRepeat,once?1:Infinity)
    action.clampWhenFinished=once
    action.setEffectiveTimeScale(1).setEffectiveWeight(1).play()
    if(Number.isFinite(phase))action.time=Math.max(0,Math.min(.999,phase))*clip.duration
    active.current={cat,action,mode:effective}
    if(cat.ball)cat.ball.visible=effective==='play'
    cat.mixer.update(0)
  },[asset,cat,clipName,effective,replay,phase])
  useFrame(({gl},dt)=>{
    if(!root.current||!visible)return
    const moving=effective==='walk'
    const step=Math.min(.066,dt)
    const action=active.current?.action
    if(reduced.current&&effective==='pet'&&!Number.isFinite(phase)&&action){
      // A quiet still of the palm resting on the cat rather than hovering.
      action.time=action.getClip().duration*.35
      cat.mixer.update(0)
    }else if(!Number.isFinite(phase)&&!reduced.current){
      if(moving)distance.current+=step*catWalkSpeed
      cat.mixer.update(step)
    }
    if(petClock)petClock.current=effective==='pet'&&action?action.time/action.getClip().duration:null
    if(coatReview&&moving){
      root.current.position.set(...catReviewPose);root.current.rotation.y=0
    }else if(moving){
      const p=petWalkPose(distance.current)
      root.current.position.set(p.x,.008,p.z)
      root.current.rotation.y=p.yaw
    }else{
      const p=isSofaPet(effective)?petPose.sofa:petPose[effective]??petPose.sleep
      root.current.position.set(...p.position);root.current.rotation.y=p.yaw
    }
    gl.domElement.dataset.petCoat=coat
    gl.domElement.dataset.petMode=effective
    gl.domElement.dataset.petClip=clipName
    if((import.meta.env.VITE_V23_REVIEW==='1'||import.meta.env.VITE_V22_REVIEW==='1')){
      gl.domElement.dataset.petPhase=petClock?.current?.toFixed(3)??''
      const lids=cat.eyelids
      gl.domElement.dataset.petEyesClosed=(lids?.part.morphTargetInfluences[lids.i]??0).toFixed(3)
    }
    gl.domElement.dataset.petPosition=root.current.position.toArray().map(n=>n.toFixed(3)).join(',')
  },-1.05)
  return <group ref={root} visible={visible}>
    <mesh position={[effective==='sleep'?-.035:0,.003,.025]} rotation={[-Math.PI/2,0,0]}>
      <planeGeometry args={[effective==='sleep'?.49:.31,effective==='sleep'?.47:.58]}/>
      <shaderMaterial transparent depthWrite={false} toneMapped={false}
        vertexShader="varying vec2 p; void main(){p=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}"
        fragmentShader="varying vec2 p; void main(){vec2 q=(p-.5)*2.0;float d=dot(q,q);gl_FragColor=vec4(.08,.046,.032,.24*(1.0-smoothstep(.03,1.0,d)));}"/>
    </mesh>
    <primitive object={cat.scene} dispose={null}/>
  </group>
}
