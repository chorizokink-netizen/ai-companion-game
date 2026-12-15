import React, {Component, Suspense, use, useEffect, useMemo, useState} from 'react'
import {Canvas, useFrame, useThree} from '@react-three/fiber'
import {useGLTF, useTexture} from '@react-three/drei'
import {SRGBColorSpace, Vector3} from 'three'
import Avatar from './Avatar.jsx'

const modelUrl = (manifest,file) => `${import.meta.env.BASE_URL}models/${file}?v=${manifest.files?.[file]?.sha256?.slice(0,12) ?? manifest.schemaVersion}`
let manifestPromise
function getManifest(){
  return manifestPromise ??= fetch(`${import.meta.env.BASE_URL}models/manifest.json?v=2`).then(r=>{
    if(!r.ok)throw Error('Could not load 3D asset manifest')
    return r.json()
  })
}
const activities = {
  room: {anchor:'Anchor_Spawn', clip:'idle', focus:[-.1,1.08,-.08], offset:[-5.8,4.9,8.5], width:8.7, height:4.6},
  movie: {anchor:'Anchor_MovieSeat', clip:'watch_movie', focus:[.29,.94,1.46], offset:[-2.15,3.9,6.3], width:6.4, height:2.9},
  cook: {anchor:'Anchor_Cook', clip:'cook', focus:[2.13,1.17,-2.36], offset:[-3.8,2.38,4.6], width:3.05, height:2.5},
  paint: {anchor:'Anchor_Paint', clip:'paint', focus:[1.22,1.08,1.84], offset:[-1.6,1.42,-2.50], width:2.65, height:2.5},
  game: {anchor:'Anchor_BoardGame', clip:'board_game', focus:[-1.8,.85,-1.6], offset:[-2.1,2.40,3.3], width:2.85, height:2.4},
  tea: {anchor:'Anchor_Tea', clip:'drink_tea', focus:[2.48,1.02,-.64], offset:[-2.55,1.35,-1.68], width:2.65, height:2.4},
}
const previewCamera = {focus:[0,.99,0],offset:[.34,.21,5.5],width:1.04,height:2.02}
const labels={room:'дім',movie:'кіно',cook:'кухня',paint:'малювання',game:'настільна гра',tea:'чай'}

function Frame({settings}) {
  const {size,camera}=useThree()
  useFrame(()=>{
    const {focus,offset,width,height}=settings
    camera.position.set(focus[0]+offset[0],focus[1]+offset[1],focus[2]+offset[2])
    camera.lookAt(...focus)
    const zoom=Math.min(size.width/width,size.height/height)
    if(camera.zoom!==zoom){camera.zoom=zoom;camera.updateProjectionMatrix()}
  })
  return null
}

function RoomModel({manifest}) {
  const gltf=useGLTF(modelUrl(manifest,manifest.room.file),false,true)
  const lm=useTexture(modelUrl(manifest,manifest.room.lightmap.file))
  const {scene,materials}=useMemo(()=>{
    lm.colorSpace=SRGBColorSpace;lm.channel=manifest.room.lightmap.threeTextureChannel
    lm.flipY=manifest.room.lightmap.flipY;lm.needsUpdate=true
    const scene=gltf.scene.clone(true), clones=new Map()
    scene.traverse(m=>{
      if(!m.isMesh)return
      const apply=source=>{
        if(!clones.has(source)){
          const mat=source.clone()
          mat.lightMap=lm
          mat.lightMapIntensity=1.30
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
        }
        return clones.get(source)
      }
      m.material=Array.isArray(m.material)?m.material.map(apply):apply(m.material)
    })
    return {scene,materials:[...clones.values()]}
  },[gltf.scene,lm])
  useEffect(()=>()=>materials.forEach(m=>m.dispose()),[materials])
  return <primitive object={scene} dispose={null}/>
}

// Each animation is in-place at its station; changing activities relocates the
// avatar directly, rather than playing a straight-line path through furniture.
const screenCenter = new Vector3(3.016,1.018,1.62)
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
  const pos=preview?[0,0,0]:[...anchor.position]
  let yaw=preview?.12:anchor.yawYRadians
  if(!preview&&activity==='room')yaw=-.56
  if(!preview&&activity==='movie')yaw=Math.atan2(screenCenter.x-pos[0],screenCenter.z-pos[2])
  // Pull the tea station away from the table's lower legs; the cup is in hand.
  if(!preview&&activity==='tea')pos[0]-=.12
  const clip=preview||activity==='room'?(speaking?'talk':'idle'):scene.clip
  return <group position={pos} rotation={[0,yaw,0]}>
    <Avatar avatar={avatar} clip={clip} speaking={speaking} manifest={manifest} station={preview?'preview':activity}/>
  </group>
}
function Ready({notify}) {
  useEffect(()=>{notify(true);return ()=>notify(false)},[notify])
  return null
}
function Scene({avatar,activity,speaking,preview,onReady}){
  const manifest=use(getManifest())
  return <>
    {preview?<Platform/>:<RoomModel manifest={manifest}/>}
    {!preview&&activity==='movie'&&<MovieScreen/>}
    <Pose manifest={manifest} avatar={avatar} activity={activity} speaking={speaking} preview={preview}/>
    <Ready notify={onReady}/>
  </>
}
function Lights({movie,preview}) {
  return <>
    <hemisphereLight args={[movie?'#b4d2ec':'#fff2e0',movie?'#625467':'#89715d',movie?1.18:1.70]}/>
    <directionalLight position={[-3,5,4]} color={movie?'#e4e9ff':'#fff1d2'} intensity={movie?1.3:2.2}/>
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
const Fallback=({loading=false})=><div style={{display:'grid',placeItems:'center',height:'100%',background:'#36534e',color:'#f8e6ce',padding:'1rem',textAlign:'center'}}>{loading?'Завантаження 3D…':'3D недоступне. Чат і налаштування залишаються доступними.'}</div>

export default function Room({avatar,activity='room',speaking=false,preview=false}){
  const [ready,setReady]=useState(false)
  const settings=preview?previewCamera:(activities[activity]??activities.room)
  return <div className="companion-canvas" data-scene-ready={ready?'true':'false'} style={{width:'100%',height:'100%',overflow:'hidden'}} role="img"
    aria-label={preview?'Тривимірний персонаж':`Тривимірна кімната: ${labels[activity]??labels.room}`}>
    <SceneBoundary fallback={<Fallback/>}>
      <Canvas orthographic camera={{position:[2,3,7],zoom:100,near:.1,far:60}} dpr={[1,1.25]}
        style={{width:'100%',height:'100%',touchAction:'auto'}}
        gl={{alpha:false,antialias:true,powerPreference:'high-performance'}} fallback={<Fallback/>}>
        <color attach="background" args={[preview?'#36564e':'#625950']}/>
        <Frame settings={settings}/><Lights preview={preview} movie={!preview&&activity==='movie'}/>
        <Suspense fallback={null}>
          <Scene avatar={avatar} activity={activity} speaking={speaking} preview={preview} onReady={setReady}/>
        </Suspense>
      </Canvas>
    </SceneBoundary>
  </div>
}
