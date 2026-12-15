import React, {Component, Suspense, use, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {Canvas, useFrame, useThree} from '@react-three/fiber'
import {useGLTF, useTexture} from '@react-three/drei'
import {LinearFilter, SRGBColorSpace, Vector3} from 'three'
import Avatar from './Avatar.jsx'
import SceneLoading from './SceneLoading.jsx'
import {MobileFrameBudget,pixelTiers} from './MobileFrameBudget.jsx'

const modelUrl = (manifest,file) => `${import.meta.env.BASE_URL}models/${file}?v=${manifest.files?.[file]?.sha256?.slice(0,12) ?? manifest.schemaVersion}`
let manifestPromise
function getManifest(){
  return manifestPromise ??= fetch(`${import.meta.env.BASE_URL}models/manifest.json?v=3`).then(r=>{
    if(!r.ok)throw Error('Could not load 3D asset manifest')
    return r.json()
  })
}
const activities = {
  room:  {anchor:'Anchor_Spawn', clip:'idle',        eye:[ .47,1.55,5.04], focus:[ .00,.89,1.96], fov:40},
  movie: {anchor:'Anchor_MovieSeat', clip:'watch_movie',eye:[-.18,1.19,3.05], focus:[-2.31,.63,1.46], fov:36},
  cook:  {anchor:'Anchor_Cook', clip:'cook',         eye:[-.63,1.56,-2.24], focus:[2.26,.91,-2.13], fov:42},
  paint: {anchor:'Anchor_Paint', clip:'paint',       eye:[-1.67,1.56,2.62], focus:[1.35,.90,1.81], fov:42},
  game:  {anchor:'Anchor_BoardGame', clip:'board_game',eye:[.41,1.21,-.57], focus:[-1.87,.65,-1.53], fov:41},
  tea:   {anchor:'Anchor_Tea', clip:'drink_tea',     eye:[ .07,1.24,.83], focus:[2.43,.79,-.88], fov:38},
}
const previewCamera = {eye:[.34,1.24,3.33],focus:[0,.90,0],fov:36}
const teaSeat = [2.20,.008,-1.17]
const teaYaw = -.16
const labels={room:'дім',movie:'кіно',cook:'кухня',paint:'малювання',game:'настільна гра',tea:'чай'}

function Frame({settings}) {
  const {size,camera}=useThree()
  useFrame(()=>{
    const {focus,eye,fov}=settings
    camera.position.set(...eye)
    camera.lookAt(...focus)
    // Keep portrait framing while avoiding the ultra-wide look on desktop.
    const aspect=size.width/Math.max(1,size.height)
    const lens=fov + Math.max(0,.61-aspect)*16
    if(camera.fov!==lens){camera.fov=lens;camera.updateProjectionMatrix()}
  })
  return null
}

function RoomModel({manifest}) {
  const gltf=useGLTF(modelUrl(manifest,manifest.room.file),false,true)
  const lm=useTexture(modelUrl(manifest,manifest.room.lightmap.file))
  const {scene,materials}=useMemo(()=>{
    lm.colorSpace=SRGBColorSpace;lm.channel=manifest.room.lightmap.threeTextureChannel
    lm.flipY=manifest.room.lightmap.flipY;lm.minFilter=LinearFilter;lm.generateMipmaps=false;lm.needsUpdate=true
    const scene=gltf.scene.clone(true), clones=new Map(), matte=new Map()
    const localLight=source=>{
      const key=source.name
      if(!matte.has(key)){
        const original=gltf.materials[key]??source
        const lit=original.clone()
        lit.lightMap=null
        lit.roughness=Math.max(lit.roughness,.70)
        matte.set(key,lit)
      }
      return matte.get(key)
    }
    const originalRoomMaterial=new WeakMap()
    scene.traverse(m=>{
      if(!m.isMesh)return
      const apply=source=>{
        const isCurtain=source.name==='Oat bouclé'&&(m.name.startsWith('Window')||m.parent?.name==='Window')
        if(isCurtain)return localLight(source)
        if(!clones.has(source)){
          const mat=source.clone()
          mat.lightMap=lm
          mat.lightMapIntensity=1.22
          // The room already has static direct and indirect irradiance baked in.
          // Keep the dynamic lights for the avatar only; preserve baked light,
          // the authored glTF materials and any emissive signage.
          // Clear the accumulated room lighting just before the baked irradiance
          // gets applied by Three's standard BRDF.
          mat.onBeforeCompile=shader=>{
            shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_maps>',`
              reflectedLight.directDiffuse = vec3(0.0);
              reflectedLight.directSpecular = vec3(0.0);
              iblIrradiance = vec3(0.0);
              irradiance *= 0.12;
              radiance = vec3(0.0);
              #include <lights_fragment_maps>
            `)
          }
          clones.set(source,mat)
          originalRoomMaterial.set(mat,source)
        }
        return clones.get(source)
      }
      m.material=Array.isArray(m.material)?m.material.map(apply):apply(m.material)
    })
    // Repeat the existing chair and glazed tea set as static set dressing.
    // These meshes were exported in world coordinates with identity transforms.
    const repeat=(name,newName,center,position,rotation=0,scale=1)=>{
      const copy=scene.getObjectByName(name)?.clone(true)
      if(!copy)return
      const matrix=copy.matrix.makeRotationY(rotation).scale(new Vector3(scale,scale,scale))
      const pivot=new Vector3(...center).applyMatrix4(matrix)
      matrix.setPosition(new Vector3(...position).sub(pivot))
      matrix.decompose(copy.position,copy.quaternion,copy.scale)
      copy.name=newName
      copy.traverse(mesh=>{
        if(!mesh.isMesh)return
        const apply=material=>localLight(originalRoomMaterial.get(material)??material)
        mesh.material=Array.isArray(mesh.material)?mesh.material.map(apply):apply(mesh.material)
      })
      scene.add(copy)
    }
    repeat('GameChairA','TeaChair',[-1.87,.008,-1.064],teaSeat,teaYaw-Math.PI)
    repeat('TeaCup','SecondTeaCup',[2.772,.752,-.537],[2.683,.750,-.392],.4,.91)
    repeat('Kettle','TeaKettle',[1.74,.881,-2.79],[2.88,.742,-.66],-.63,.69)
    return {scene,materials:[...clones.values(),...matte.values()]}
  },[gltf.scene,lm])
  useEffect(()=>()=>materials.forEach(m=>m.dispose()),[materials])
  return <primitive object={scene} dispose={null}/>
}

// Each animation is in-place at its station; changing activities relocates the
// avatar directly, rather than playing a straight-line path through furniture.
const screenCenter = new Vector3(3.016,1.018,1.62)
function LivingBackdrop(){
  return <group position={[-3.52,1.4,.15]} rotation={[0,Math.PI/2,0]}>
    <mesh>
      <planeGeometry args={[6.02,2.8]}/>
      <meshStandardMaterial color="#aca294" roughness={.96}/>
    </mesh>
    <mesh position={[0,-1.333,.014]}>
      <boxGeometry args={[6.02,.134,.05]}/>
      <meshStandardMaterial color="#9d7751" roughness={.9}/>
    </mesh>
    <mesh position={[-.90,.43,.018]}>
      <boxGeometry args={[1.10,.57,.035]}/>
      <meshStandardMaterial color="#584039" roughness={.75}/>
    </mesh>
    <mesh position={[-.90,.43,.039]}>
      <planeGeometry args={[1.04,.51]}/>
      <meshStandardMaterial color="#cabba1" roughness={.96}/>
    </mesh>
    <mesh position={[-.90,.43,.041]}>
      <planeGeometry args={[.70,.32]}/>
      <meshStandardMaterial color="#819395" roughness={.92}/>
    </mesh>
  </group>
}
function MovieScreen(){
  return <mesh position={[3.010,1.018,1.62]} rotation={[0,-Math.PI/2,0]}>
    <planeGeometry args={[1.58,.85]}/>
    <shaderMaterial toneMapped={false}
      vertexShader="varying vec2 vUV; void main(){vUV=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}"
      fragmentShader={`
        varying vec2 vUV;
        void main(){
          float t=vUV.x,y=vUV.y;
          vec3 sky=mix(vec3(.37,.45,.57),vec3(.11,.18,.34),y);
          vec3 rgb=mix(sky,vec3(.96,.83,.66),1.0-smoothstep(.058,.063,distance(vUV*vec2(1.8,1.0),vec2(1.25,.67))));
          float ridge=.36+.14*sin(t*6.2)+.052*sin(t*25.0);
          rgb=mix(vec3(.21,.32,.40),rgb,smoothstep(ridge-.008,ridge+.008,y));
          ridge=.20+.06*sin(t*9.5+1.0)+.025*sin(t*22.0);
          rgb=mix(vec3(.11,.21,.23),rgb,smoothstep(ridge-.008,ridge+.008,y));
          gl_FragColor=vec4(rgb,1.0);
        }`}
    />
  </mesh>
}
function Pose({manifest,avatar,activity,speaking,preview}){
  const scene=activities[activity]??activities.room
  const anchor=manifest.room.anchors[scene.anchor]
  const pos=preview?[0,0,0]:activity==='tea'?teaSeat:[...anchor.position]
  let yaw=preview?.12:anchor.yawYRadians
  if(!preview&&activity==='room')yaw=.10
  if(!preview&&activity==='movie')yaw=Math.atan2(screenCenter.x-pos[0],screenCenter.z-pos[2])
  if(!preview&&activity==='tea')yaw=teaYaw
  const clip=preview||activity==='room'?(speaking?'talk':'idle'):scene.clip
  return <group position={pos} rotation={[0,yaw,0]}>
    <Avatar avatar={avatar} clip={clip} speaking={speaking} manifest={manifest} station={preview?'preview':activity}/>
  </group>
}
function Ready({notify}) {
  const frames=useRef(0)
  useLayoutEffect(()=>{frames.current=0;return ()=>notify(false)},[notify])
  useFrame(()=>{if(frames.current<2&&++frames.current===2)notify(true)})
  return null
}
function EveningWindow({manifest}) {
  const texture=useTexture(modelUrl(manifest,manifest.room.windowView.file))
  useEffect(()=>{
    texture.colorSpace=SRGBColorSpace
    texture.needsUpdate=true
  },[texture])
  return <mesh position={[3.53,1.585,-.535]} rotation={[0,-Math.PI/2,0]}>
    <planeGeometry args={[2.17,1.49]}/>
    <meshBasicMaterial map={texture} toneMapped={false}/>
  </mesh>
}
function Scene({avatar,activity,speaking,preview,onReady}){
  const manifest=use(getManifest())
  return <>
    {preview?<Platform/>:<RoomModel manifest={manifest}/>}
    {!preview&&manifest.room.windowView&&<Suspense fallback={null}><EveningWindow manifest={manifest}/></Suspense>}
    {!preview&&<LivingBackdrop/>}
    {!preview&&activity==='movie'&&<MovieScreen/>}
    <Pose manifest={manifest} avatar={avatar} activity={activity} speaking={speaking} preview={preview}/>
    <Ready notify={onReady}/>
  </>
}
function Lights({movie,preview}) {
  return <>
    <hemisphereLight args={[movie?'#b4d2ec':'#fff2e0',movie?'#625467':'#89715d',movie?1.40:1.70]}/>
    <directionalLight position={[-3,5,4]} color={movie?'#e4e9ff':'#fff1d2'} intensity={movie?1.48:2.2}/>
    {movie&&<pointLight position={[2.8,1.26,1.63]} color='#b6d2fb' intensity={18} distance={7} decay={2}/>}
    <directionalLight position={[3,2,-3]} color='#b6d6ef' intensity={preview?1.35:.85}/>
  </>
}
function Platform(){
  return <mesh position={[0,-.055,0]}>
    <cylinderGeometry args={[.53,.61,.105,48]}/>
    <meshStandardMaterial color='#6b8f82' roughness={.95}/>
  </mesh>
}
class SceneBoundary extends Component {
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  render(){return this.state.failed?this.props.fallback:this.props.children}
}
function Fallback() {
  return <div className="scene-unavailable" role="status">3D недоступне. Чат і налаштування залишаються доступними.</div>
}

export default function Room({avatar,activity='room',speaking=false,preview=false}){
  const [ready,setReady]=useState(false)
  const [pixelRatio,setPixelRatio]=useState(pixelTiers[0])
  const touch=typeof window!=='undefined'&&window.matchMedia('(pointer:coarse)').matches
  const settings=preview?previewCamera:(activities[activity]??activities.room)
  return <div className="companion-canvas" data-scene-ready={ready?'true':'false'} style={{width:'100%',height:'100%',overflow:'hidden',position:'relative'}} role="group"
    aria-label={preview?'Тривимірний персонаж':`Тривимірна кімната: ${labels[activity]??labels.room}`}>
    <SceneBoundary fallback={<Fallback/>}>
      <Canvas camera={{position:settings.eye,fov:settings.fov,near:.08,far:30}} dpr={[1,preview?pixelTiers[0]:pixelRatio]} shadows={false}
        style={{width:'100%',height:'100%',touchAction:'auto'}}
        gl={{alpha:false,antialias:true,powerPreference:'high-performance'}} fallback={<Fallback/>}>
        <color attach="background" args={[preview?'#36564e':'#625950']}/>
        <MobileFrameBudget enabled={touch&&!preview} ready={ready} onTier={setPixelRatio}/>
        <Frame settings={settings}/><Lights preview={preview} movie={!preview&&activity==='movie'}/>
        <Suspense fallback={null}>
          <Scene avatar={avatar} activity={activity} speaking={speaking} preview={preview} onReady={setReady}/>
        </Suspense>
      </Canvas>
      <SceneLoading ready={ready}/>
    </SceneBoundary>
  </div>
}
