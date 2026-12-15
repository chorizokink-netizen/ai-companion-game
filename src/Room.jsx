import React, {Component, Suspense, use, useEffect, useMemo, useLayoutEffect, useRef, useState} from 'react'
import {Canvas, useFrame, useThree} from '@react-three/fiber'
import {useGLTF, useTexture} from '@react-three/drei'
import {LinearFilter, SRGBColorSpace, Vector3} from 'three'
import {ScanFace} from 'lucide-react'
import Avatar from './Avatar.jsx'

const modelUrl = (manifest,file) => `${import.meta.env.BASE_URL}models/${file}?v=${manifest.files?.[file]?.sha256?.slice(0,12) ?? manifest.schemaVersion}`
let manifestPromise
function getManifest(){
  return manifestPromise ??= fetch(`${import.meta.env.BASE_URL}models/manifest.json?v=5`).then(r=>{
    if(!r.ok)throw Error('Could not load 3D asset manifest')
    return r.json()
  })
}
// The portrait cinema blocking keeps the seated actor and the same television
// in a single shot. The seat is centered between the cushion seams, with the
// pelvis near the cushion's back half rather than its rounded front lip.
const movieSeat = [-2.49,.008,1.534]
const tvHome = new Vector3(3.016,1.018,1.62)
const movieScreen = new Vector3(-.83,1.018,-.75)
const movieScreenTurn = .85
const activities = {
  room:  {anchor:'Anchor_Spawn', clip:'idle',        eye:[ .47,1.55,5.04], focus:[ .00,.89,1.96], fov:40},
  movie: {anchor:'Anchor_MovieSeat', clip:'watch_movie',eye:[-1.60,1.16,3.86], focus:[-1.67,.86,1.19], fov:67},
  cook:  {anchor:'Anchor_Cook', clip:'cook',         eye:[-.63,1.56,-2.24], focus:[2.26,.91,-2.13], fov:42},
  paint: {anchor:'Anchor_Paint', clip:'paint',       eye:[-1.67,1.56,2.62], focus:[1.35,.90,1.81], fov:42},
  game:  {anchor:'Anchor_BoardGame', clip:'board_game',eye:[.41,1.21,-.57], focus:[-1.87,.65,-1.53], fov:41},
  tea:   {anchor:'Anchor_Tea', clip:'drink_tea',     eye:[ .07,1.24,.83], focus:[2.43,.79,-.88], fov:38},
}
const previewCamera = {eye:[.34,1.24,3.33],focus:[0,.90,0],fov:36}
// Close-up in the actual room, just in front of Anchor_Spawn. Match the
// standing avatar's eye level without using a short, distorting portrait lens.
const portraitCamera = {eye:[.062,1.654,2.823],focus:[-.158,1.618,2.06],fov:30}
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

function RoomModel({manifest,movie}) {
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
    // Give the board-game reach physical clearance. The old
    // dining top passed through both avatars' hands as they approached it.
    // Bring the table's near rim forward while keeping the board at reach.
    for(const [name,depth,offset] of [['GameTable',.50,-.17],['BoardGame',.67,-.10]]){
      const piece=scene.getObjectByName(name)
      if(!piece)continue
      const centerZ=manifest.room.anchors.Anchor_BoardSurface.position[2]
      piece.scale.z=depth
      piece.position.z=centerZ*(1-depth)+offset
    }
    repeat('TeaCup','SecondTeaCup',[2.772,.752,-.537],[2.683,.750,-.392],.4,.91)
    repeat('Kettle','TeaKettle',[1.74,.881,-2.79],[2.88,.742,-.66],-.63,.69)
    return {scene,materials:[...clones.values(),...matte.values()]}
  },[gltf.scene,lm])
  useEffect(()=>()=>materials.forEach(m=>m.dispose()),[materials])
  useLayoutEffect(()=>{
    // Put the TV and its cabinet on the same transform; their baked geometry
    // uses room-space coordinates. Keep the standing console on the floor.
    for(const material of materials)if(material.lightMap)material.lightMapIntensity=movie ? .88 : 1.22
    const delta=movieScreen.clone().setY(tvHome.y)
    for(const name of ['Television','MediaConsole']){
      const piece=scene.getObjectByName(name)
      if(!piece)continue
      piece.rotation.y=movie?movieScreenTurn:0
      if(movie)piece.position.copy(delta).sub(tvHome.clone().applyQuaternion(piece.quaternion))
      else piece.position.set(0,0,0)
    }
  },[scene,materials,movie])
  return <primitive object={scene} dispose={null}/>
}

// Each animation is in-place at its station; changing activities relocates the
// avatar directly, rather than playing a straight-line path through furniture.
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
// Original fictional film frame, drawn in the screen shader so it needs no
// video download and remains readable at phone size.
function MovieScreen(){
  const mat=useRef(null)
  const uniforms=useMemo(()=>({uTime:{value:0}}),[])
  useFrame((_,dt)=>{if(mat.current)mat.current.uniforms.uTime.value+=Math.min(.08,dt)})
  return <mesh position={[movieScreen.x-.007*Math.cos(movieScreenTurn),movieScreen.y,movieScreen.z+.007*Math.sin(movieScreenTurn)]} rotation={[0,-Math.PI/2+movieScreenTurn,0]}>
    <planeGeometry args={[1.58,.85]}/>
    <shaderMaterial ref={mat} uniforms={uniforms} toneMapped={false}
      vertexShader="varying vec2 vUV; void main(){vUV=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}"
      fragmentShader={`
        varying vec2 vUV;
        uniform float uTime;
        float hash(float p){return fract(sin(p*127.1)*43758.5453);}
        float trees(vec2 p,float density,float phase){
          float cell=p.x*density, id=floor(cell);
          float stem=abs(fract(cell)-.5), high=.14+.36*hash(id+phase);
          float y=p.y/high;
          float width=clamp(.46*(1.-y)*(.83+.17*cos(y*57.)),.032,.45);
          return 1.-smoothstep(width-.055,width+.055,stem+.6*step(1.,y));
        }
        void main(){
          float t=vUV.x,y=vUV.y;
          if(y<.075||y>.925){gl_FragColor=vec4(.023,.026,.032,1.);return;}
          float pan=sin(uTime*.13)*.018;
          vec2 uv=vec2(t+pan,(y-.075)/.85);
          vec3 sky=mix(vec3(.84,.57,.40),vec3(.18,.32,.49),smoothstep(.06,.98,uv.y));
          vec2 sun=(uv-vec2(.68,.66))*vec2(1.86,1.);
          sky+=vec3(.50,.31,.16)*exp(-length(sun)*8.0);
          sky=mix(sky,vec3(1.,.88,.67),1.-smoothstep(.053,.056,length(sun)));
          vec3 rgb=sky;
          float ridge=.32+.16*sin(uv.x*5.2+.65)+.043*sin(uv.x*17.)+.014*sin(uv.x*56.);
          rgb=mix(vec3(.28,.36,.48),rgb,smoothstep(ridge-.008,ridge+.008,uv.y));
          ridge=.27+.107*sin(uv.x*10.4-1.6)+.02*sin(uv.x*32.);
          rgb=mix(vec3(.20,.29,.37),rgb,smoothstep(ridge-.008,ridge+.008,uv.y));
          float mask=max(1.-smoothstep(.19,.21,uv.y),trees(vec2(uv.x+.041,uv.y-.18),42.,3.)*.86);
          rgb=mix(rgb,vec3(.11,.21,.23),mask*.88);
          mask=max(1.-smoothstep(.14,.155,uv.y),trees(vec2(uv.x,uv.y-.11),69.,21.)*.93);
          rgb=mix(rgb,vec3(.064,.12,.15),mask);
          float river=.54+.22*(uv.y-.07)+.038*sin(uv.y*28.);
          float width=.072+.35*(.20-uv.y);
          float water=(1.-smoothstep(width-.009,width+.007,abs(uv.x-river)))*(1.-smoothstep(.19,.215,uv.y));
          rgb=mix(rgb,vec3(.43,.39,.39)+.035*sin(uv.y*270.+sin(uv.x*56.)),water*.81);
          vec2 h=(uv-vec2(.62,.226))*vec2(1.86,1.);
          float figure=(1.-smoothstep(.018,.022,length(h-vec2(.0,.053))))*.97;
          figure=max(figure,(1.-smoothstep(.020,.025,abs(h.x)))*step(-.02,h.y)*step(h.y,.038));
          figure=max(figure,(1.-smoothstep(.007,.011,abs(abs(h.x)-.011)))*step(-.073,h.y)*step(h.y,-.014));
          rgb=mix(rgb,vec3(.085,.074,.092),figure);
          float grain=hash(floor(t*511.)*173.+floor(y*301.)+floor(uTime*24.)*.37)-.5;
          rgb=(rgb+grain*.022)*(1.-.24*pow(length((vUV-.5)*vec2(1.4,1.)),2.));
          gl_FragColor=vec4(rgb,1.0);
        }`}
    />
  </mesh>
}
function Pose({manifest,avatar,activity,speaking,preview}){
  const scene=activities[activity]??activities.room
  const anchor=manifest.room.anchors[scene.anchor]
  const male=avatar?.gender==='male'||avatar?.gender==='man'
  const pos=preview?[0,0,0]:activity==='tea'?teaSeat:activity==='movie'?[movieSeat[0],movieSeat[1]+(male ? .019 : 0),movieSeat[2]]:[...anchor.position]
  let yaw=preview?.12:anchor.yawYRadians
  if(!preview&&activity==='room')yaw=.10
  if(!preview&&activity==='movie')yaw=Math.atan2(movieScreen.x-pos[0],movieScreen.z-pos[2])
  if(!preview&&activity==='tea')yaw=teaYaw
  const clip=preview||activity==='room'?(speaking?'talk':'idle'):scene.clip
  return <group position={pos} rotation={[0,yaw,0]}>
    <Avatar avatar={avatar} clip={clip} speaking={speaking} manifest={manifest} station={preview?'preview':activity}/>
  </group>
}
function Ready({notify}) {
  useEffect(()=>{notify(true);return ()=>notify(false)},[notify])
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
function Scene({avatar,activity,speaking,preview,portrait,onReady}){
  const manifest=use(getManifest())
  return <>
    {preview&&!portrait?<Platform/>:<RoomModel manifest={manifest} movie={!preview&&activity==='movie'}/>}
    {(!preview||portrait)&&manifest.room.windowView&&<Suspense fallback={null}><EveningWindow manifest={manifest}/></Suspense>}
    {(!preview||portrait)&&<LivingBackdrop/>}
    {!preview&&activity==='movie'&&<MovieScreen/>}
    <Pose manifest={manifest} avatar={avatar} activity={activity} speaking={speaking} preview={preview&&!portrait}/>
    <Ready notify={onReady}/>
  </>
}
function Lights({movie,preview}) {
  return <>
    <hemisphereLight args={[movie?'#b4d2ec':'#fff2e0',movie?'#625467':'#89715d',movie?1.40:1.70]}/>
    <directionalLight position={movie?[-3,5,4]:[-2.8,4.0,5.5]} color={movie?'#e4e9ff':'#fff4e8'} intensity={movie?1.48:1.98}/>
    {movie&&<pointLight position={[movieScreen.x-.19,movieScreen.y+.04,movieScreen.z]} color='#b6d2fb' intensity={18} distance={7} decay={2}/>}
    <directionalLight position={movie||preview?[3,2,-3]:[3,2.4,1.8]} color={movie||preview?'#b6d6ef':'#d7e5ef'} intensity={preview?1.35:movie?.85:.78}/>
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
  const [portrait,setPortrait]=useState(false)
  const settings=preview?(portrait?portraitCamera:previewCamera):(activities[activity]??activities.room)
  return <div className="companion-canvas" data-portrait-light={preview&&portrait?'room':undefined} data-scene-ready={ready?'true':'false'} style={{width:'100%',height:'100%',overflow:'hidden'}} role={preview?"group":"img"}
    aria-label={preview?'Тривимірний персонаж':`Тривимірна кімната: ${labels[activity]??labels.room}`}>
    <SceneBoundary fallback={<Fallback/>}>
      <Canvas camera={{position:settings.eye,fov:settings.fov,near:.08,far:30}} dpr={[1,1.25]}
        style={{width:'100%',height:'100%',touchAction:'auto'}}
        gl={{alpha:false,antialias:true,powerPreference:'high-performance'}} fallback={<Fallback/>}>
        <color attach="background" args={[preview&&!portrait?'#36564e':'#625950']}/>
        <Frame settings={settings}/><Lights preview={preview&&!portrait} movie={!preview&&activity==='movie'}/>
        <Suspense fallback={null}>
          <Scene avatar={avatar} activity={activity} speaking={speaking} preview={preview} portrait={preview&&portrait} onReady={setReady}/>
        </Suspense>
      </Canvas>
    </SceneBoundary>
    {preview&&ready&&<button type="button" className="ic stage-home" aria-label="Великий план обличчя"
      aria-pressed={portrait} title="Великий план обличчя" onClick={()=>setPortrait(show=>!show)}>
      <ScanFace size={18} aria-hidden="true"/>
    </button>}
  </div>
}
