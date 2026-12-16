import {applyRoomStyle,mapRoomStyleRole} from './room-style-materials.js'
import {fitPhysiqueProp} from './avatar-physique.js'
import {useEffect,useLayoutEffect,useMemo} from 'react'
import {useFrame,useLoader} from '@react-three/fiber'
import {AnimationClip,AnimationMixer,Group,Mesh,PlaneGeometry,Quaternion,ShaderMaterial,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'

function groundContacts(group,actor,station){
  if(!['game','movie','tea'].includes(station))return null
  const geometry=new PlaneGeometry(.157,.285)
  geometry.rotateX(-Math.PI/2)
  const material=new ShaderMaterial({
    transparent:true,depthWrite:false,toneMapped:false,
    vertexShader:`varying vec2 vUV;void main(){vUV=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 vUV;void main(){
      vec2 p=vUV*2.-1.;float a=(1.-smoothstep(.05,.95,dot(p,p)));
      gl_FragColor=vec4(.10,.075,.05,.33*a*a);
    }`
  })
  const nodes=['L','R'].map(side=>{
    const mesh=new Mesh(geometry,material)
    group.add(mesh)
    return {mesh,ankle:actor.bones.get(side+'_Foot'),toe:actor.bones.get(side+'_Toe')}
  })
  return {nodes,geometry,material,heel:new Vector3(),tip:new Vector3()}
}
const decoder=loader=>loader.setMeshoptDecoder(MeshoptDecoder)
const modelUrl=(manifest,file)=>`${import.meta.env.BASE_URL}models/${file}?v=${manifest.files[file].sha256.slice(0,12)}`

export function preloadActivity(manifest,station,male){
  const spec=manifest.activities[station]
  if(spec)useLoader.preload(GLTFLoader,[modelUrl(manifest,(male&&spec.maleFile)||spec.file),modelUrl(manifest,(male&&spec.maleMotion)||spec.motion)],decoder)
}

function themedScenery(root){
  if(!root)return null
  const object=root.clone(true), parts=[]
  object.traverse(mesh=>{
    if(!mesh.isMesh)return
    const copy=source=>{
      const role=mapRoomStyleRole(mesh,source)
      if(!role)return source
      const target=source.clone()
      parts.push({role,target,source})
      return target
    }
    mesh.material=Array.isArray(mesh.material)?mesh.material.map(copy):copy(mesh.material)
  })
  return {object,parts}
}
function fitRoomScenery(parts,style){
  for(const entry of parts)if(entry)for(const {role,target,source} of entry.parts)
    applyRoomStyle(target,style?.[role]??source)
}
function releaseScenery(parts){
  for(const entry of parts)if(entry)for(const {target} of entry.parts)target.dispose()
}

// Keep the armchair stationary while the actor walks up to it, and thereafter.
// The cup/steam remain activity animations, not part of this shared scenery.
export function TeaScenery({manifest,onReady,style}){
  const spec=manifest.activities.tea
  const [gltf]=useLoader(GLTFLoader,[modelUrl(manifest,spec.file),modelUrl(manifest,spec.motion)],decoder)
  const chair=useMemo(()=>themedScenery(gltf.scene.getObjectByName('TeaArmchair')),[gltf])
  useLayoutEffect(()=>{fitRoomScenery([chair],style);if(chair)onReady?.()},[chair,onReady,style])
  useEffect(()=>()=>releaseScenery([chair]),[chair])
  return chair?<group position={spec.pose.world} rotation-y={spec.pose.yaw}><primitive object={chair.object} dispose={null}/></group>:null
}

// The cinema cushion is part of the room once the first cinema set loads.
// Mount it at the measured sofa anchor before the actor starts to sit.
export function CinemaScenery({manifest,male,style}){
  const spec=manifest.activities.movie
  const files=[modelUrl(manifest,(male&&spec.maleFile)||spec.file),modelUrl(manifest,(male&&spec.maleMotion)||spec.motion)]
  const [gltf]=useLoader(GLTFLoader,files,decoder)
  const furniture=useMemo(()=>spec.scenery.map(name=>themedScenery(gltf.scene.getObjectByName(name))).filter(Boolean),[gltf,spec])
  useLayoutEffect(()=>fitRoomScenery(furniture,style),[furniture,style])
  useEffect(()=>()=>releaseScenery(furniture),[furniture])
  return <group position={spec.pose.world} rotation-y={spec.pose.yaw}>
    {furniture.map(({object})=><primitive key={object.name} object={object} dispose={null}/>)}
  </group>
}

// This boundary is mounted only at the selected station. Never preload the
// optional scenes for the landing page, creator, room or other activities.
export default function ActivitySet({actor,manifest,station,setMotion,male,physique,teaScenery=false}){
  const spec=manifest.activities[station]
  const motionFile=(male&&spec.maleMotion)||spec.motion
  const [props,motion]=useLoader(GLTFLoader,[modelUrl(manifest,(male&&spec.maleFile)||spec.file),modelUrl(manifest,motionFile)],decoder)
  const set=useMemo(()=>{
    const group=new Group()
    const tracks=motion.animations[0]
    for(const id of [...Object.keys(spec.fixed),...(teaScenery&&station==='tea'?[]:spec.local??[]),...spec.attached]){
      const source=props.scene.getObjectByName(id)
      if(!source)throw Error('Missing activity object: '+id)
      group.add(fitPhysiqueProp(source.clone(true),physique,male))
    }
    const clip=new AnimationClip('activity_'+station,tracks.duration,tracks.tracks.filter(t=>{
      const [target,property]=t.name.split('.')
      if(actor.bones.has(target))return property==='quaternion'||(property==='position'&&['Hips','Root'].includes(target))
      return spec.attached.includes(target)&&['position','quaternion'].includes(property)
    }))
    const steam=props.animations.find(c=>c.name===(spec.ambientClip??'CookSteam'))
    return {group,clip,steam,mixer:steam?new AnimationMixer(group):null,contacts:groundContacts(group,actor,station)}
  },[actor,props,motion,spec,station,teaScenery,physique,male])
  useLayoutEffect(()=>{
    // Local geometry/prop tracks share the same mixer clock as the avatar.
    // Stationary room props instead keep their actual world contact points.
    actor.scene.add(set.group)
    actor.scene.updateWorldMatrix(true,false)
    const orientation=actor.scene.getWorldQuaternion(new Quaternion()).invert()
    for(const [name,point] of Object.entries(spec.fixed)){
      const node=set.group.getObjectByName(name)
      node.position.copy(actor.scene.worldToLocal(new Vector3(...point)))
      node.quaternion.premultiply(orientation)
    }
    if(station==='movie'&&!spec.pose){
      // The hips/knees are squared to the sofa, while the seat root faces
      // the screen. Match the blanket to the same sofa-space turn as the bake.
      const blanket=set.group.getObjectByName('MovieBlanket')
      blanket.rotation.y=Math.PI/2-Math.atan2(1.660,-2.284)
    }
    if(set.steam)set.mixer.clipAction(set.steam).play()
    setMotion(set.clip)
    return ()=>{
      setMotion(current=>current===set.clip?null:current)
      set.group.removeFromParent()
      set.mixer?.stopAllAction()
    }
  },[actor,set,spec,setMotion,station])
  useEffect(()=>()=>{
    actor.mixer.uncacheClip(set.clip)
    set.contacts?.geometry.dispose()
    set.contacts?.material.dispose()
  },[actor,set])
  useFrame(({gl},dt)=>{
    const active=actor.mixer.existingAction(set.clip)
    if((import.meta.env.VITE_V17_REVIEW==='1'||import.meta.env.VITE_V16_REVIEW==='1'||import.meta.env.VITE_V15_REVIEW==='1'||import.meta.env.VITE_V14_REVIEW==='1'||import.meta.env.VITE_V13_REVIEW==='1'||import.meta.env.VITE_V12_REVIEW==='1'||import.meta.env.VITE_V11_REVIEW==='1'||import.meta.env.VITE_V10_REVIEW==='1')&&active?.isRunning()){
      gl.domElement.dataset.activityMotion=station
      gl.domElement.dataset.activityTime=active.time.toFixed(3)
    }
    set.mixer?.update(Math.min(dt,.06))
    if(set.contacts){
      const {heel,tip,nodes}=set.contacts
      for(const {mesh,ankle,toe} of nodes){
        if(!ankle||!toe)continue
        set.group.worldToLocal(ankle.getWorldPosition(heel))
        set.group.worldToLocal(toe.getWorldPosition(tip))
        mesh.rotation.y=Math.atan2(tip.x-heel.x,tip.z-heel.z)
        mesh.position.copy(heel.lerp(tip,.58))
        mesh.position.y=station==='movie'?.023:.012
      }
    }
    if(station==='cook'){
      const seconds=active?.time??0
      const whole=set.group.getObjectByName('CookCarrotWhole')
      const slices=set.group.getObjectByName('CookCarrotSlices')
      if(whole&&slices){
        whole.visible=seconds<2.8
        slices.visible=!whole.visible
      }
    }
  })
  return null
}
