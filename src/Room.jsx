import React, {Component, Suspense, use, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {Canvas, useFrame, useThree} from '@react-three/fiber'
import {useGLTF, useTexture} from '@react-three/drei'
import {LinearFilter, Mesh, OrthographicCamera, PlaneGeometry, Scene as ThreeScene,
  ShaderMaterial, SRGBColorSpace, Vector3, WebGLRenderTarget} from 'three'
import {ScanFace} from 'lucide-react'
import Avatar,{preloadAvatar} from './Avatar.jsx'
import SceneLoading from './SceneLoading.jsx'
import {portraitKey,portraitSource,storePortrait} from './startup-portrait.js'
import {StaticRoomPass,roomLayer} from './StaticRoomPass.jsx'
import {batchRoomFurniture,buildRoomVisibility} from './room-batches.js'
import {MobileFrameBudget,pixelTiers,callPixelTiers} from './MobileFrameBudget.jsx'

import {manifestPath} from './model-manifest.js'
import {readStartupAsset} from './startup-assets.js'

const modelUrl = (manifest,file) => `${import.meta.env.BASE_URL}models/${file}?v=${manifest.files?.[file]?.sha256?.slice(0,12) ?? manifest.schemaVersion}`
let manifestPromise
function getManifest(){
  return manifestPromise ??= readStartupAsset(`${import.meta.env.BASE_URL}${manifestPath}`).then(bytes=>JSON.parse(new TextDecoder().decode(bytes)))
    .catch(error=>{manifestPromise=undefined;throw error})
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
// Keep the lens directly in front of the avatar's eyes; frame the head and
// shoulders a little below that line rather than looking down from above.
const callCamera = {eye:[-.16,1.65,3.06],focus:[-.16,1.56,2.01],fov:35}
// A brief wider opening shot keeps the raised palm in the portrait viewport.
const greetingCamera = {eye:[-.34,1.70,4.16],focus:[-.34,1.44,2.01],fov:42}
const teaSeat = [2.20,.008,-1.17]
const teaYaw = -.16

function Frame({settings,revision}) {
  const {size,camera}=useThree()
  useLayoutEffect(()=>{
    const {focus,eye,fov}=settings
    camera.position.set(...eye)
    camera.lookAt(...focus)
    // Keep portrait framing while avoiding the ultra-wide look on desktop.
    const aspect=size.width/Math.max(1,size.height)
    const lens=fov + Math.max(0,.61-aspect)*16
    if(camera.fov!==lens){camera.fov=lens;camera.updateProjectionMatrix()}
    camera.layers.enable(roomLayer)
    camera.updateMatrixWorld()
    revision.current.key++
  },[settings,size.width,size.height,camera,revision])
  return null
}

function CallFrame({greeting}) {
  const {size,camera}=useThree()
  const framing=useRef(null)
  const target=greeting?greetingCamera:callCamera
  const aspect=size.width/Math.max(1,size.height)
  const lens=target.fov+Math.max(0,.61-aspect)*16
  useLayoutEffect(()=>{
    if(!framing.current){
      framing.current={look:new Vector3(...target.focus),goal:new Vector3(...target.focus)}
      camera.position.set(...target.eye)
      camera.lookAt(...target.focus)
      camera.fov=lens
      camera.updateProjectionMatrix()
    }
    else framing.current.goal.set(...target.focus)
  },[camera,target,lens])
  useFrame((_,dt)=>{
    const current=framing.current
    if(!current)return
    const [x,y,z]=target.eye
    if(Math.abs(camera.position.x-x)+Math.abs(camera.position.y-y)+Math.abs(camera.position.z-z)+Math.abs(camera.fov-lens)<.001)return
    const t=1-Math.exp(-Math.min(dt,.08)*7)
    camera.position.x+=(x-camera.position.x)*t
    camera.position.y+=(y-camera.position.y)*t
    camera.position.z+=(z-camera.position.z)*t
    current.look.lerp(current.goal,t)
    camera.lookAt(current.look)
    camera.fov+=(lens-camera.fov)*t
    camera.updateProjectionMatrix()
  })
  return null
}

// Review builds count actual renderer submissions. A positive frame priority
// replaces, rather than adds to, R3F's own automatic render for this canvas.
function CallReviewFrames({ready}) {
  useFrame(({gl,scene,camera})=>{
    gl.render(scene,camera)
    if(ready&&gl.info.render.calls>0)gl.domElement.__callRenderedFrames=(gl.domElement.__callRenderedFrames??0)+1
  },1)
  return null
}

const moveableFurniture=new Set(['Television','MediaConsole'])
function RoomModel({manifest,activity,revision}) {
  const gltf=useGLTF(modelUrl(manifest,manifest.room.file),false,true)
  const lm=useTexture(modelUrl(manifest,manifest.room.lightmap.file))
  const {camera,size}=useThree()
  const {scene,materials,geometry,updateVisibility}=useMemo(()=>{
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
    const geometry=batchRoomFurniture(scene,moveableFurniture)
    scene.traverse(o=>{if(o.isMesh)o.layers.set(roomLayer)})
    return {scene,geometry,updateVisibility:buildRoomVisibility(scene),materials:[...clones.values(),...matte.values()]}
  },[gltf.scene,lm])
  useEffect(()=>()=>{materials.forEach(m=>m.dispose());geometry.forEach(g=>g.dispose())},[materials,geometry])
  useLayoutEffect(()=>{
    // Put the TV and its cabinet on the same transform; their baked geometry
    // uses room-space coordinates. Keep the standing console on the floor.
    const movie=activity==='movie'
    for(const material of materials)if(material.lightMap)material.lightMapIntensity=movie ? .88 : 1.22
    const delta=movieScreen.clone().setY(tvHome.y)
    for(const name of ['Television','MediaConsole']){
      const piece=scene.getObjectByName(name)
      if(!piece)continue
      piece.rotation.y=movie?movieScreenTurn:0
      if(movie)piece.position.copy(delta).sub(tvHome.clone().applyQuaternion(piece.quaternion))
      else piece.position.set(0,0,0)
    }
    updateVisibility(camera)
    revision.current.key++
  },[scene,materials,activity,updateVisibility,camera,size.width,size.height,revision])
  return <primitive object={scene} dispose={null}/>
}

// Each animation is in-place at its station; changing activities relocates the
// avatar directly, rather than playing a straight-line path through furniture.
function LivingBackdrop(){
  const setLayer=node=>node?.traverse(o=>{if(o.isMesh)o.layers.set(roomLayer)})
  return <group ref={setLayer} position={[-3.52,1.4,.15]} rotation={[0,Math.PI/2,0]}>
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
const filmVertex="varying vec2 vUV; void main(){vUV=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}"
const filmArt=`
        varying vec2 vUV;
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
          vec2 uv=vec2(t,(y-.075)/.85);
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
          rgb=rgb*(1.-.24*pow(length((vUV-.5)*vec2(1.4,1.)),2.));
          gl_FragColor=vec4(rgb,1.0);
        }`

function MovieScreen(){
  const gl=useThree(state=>state.gl)
  const film=useMemo(()=>{
    const target=new WebGLRenderTarget(256,144,{depthBuffer:false})
    const geometry=new PlaneGeometry(2,2)
    const material=new ShaderMaterial({vertexShader:filmVertex,fragmentShader:filmArt,toneMapped:false})
    const scene=new ThreeScene(), camera=new OrthographicCamera(-1,1,1,-1,.01,2)
    camera.position.z=1
    scene.add(new Mesh(geometry,material))
    return {scene,camera,geometry,material,target,uniforms:{uTime:{value:0},art:{value:target.texture}},drawn:false}
  },[])
  useEffect(()=>{
    const reset=()=>{film.drawn=false}
    gl.domElement.addEventListener('webglcontextrestored',reset)
    return ()=>{
      gl.domElement.removeEventListener('webglcontextrestored',reset)
      film.geometry.dispose();film.material.dispose();film.target.dispose()
    }
  },[film,gl])
  useFrame((_,dt)=>{
    // The movie's detailed landscape is generated once. Only the original
    // slow pan and subtle animated grain need per-frame work.
    if(!film.drawn){
      const previous=gl.getRenderTarget()
      gl.setRenderTarget(film.target)
      gl.render(film.scene,film.camera)
      gl.setRenderTarget(previous)
      film.drawn=true
    }
    film.uniforms.uTime.value+=Math.min(.08,dt)
  })
  return <mesh position={[movieScreen.x-.007*Math.cos(movieScreenTurn),movieScreen.y,movieScreen.z+.007*Math.sin(movieScreenTurn)]} rotation={[0,-Math.PI/2+movieScreenTurn,0]}>
    <planeGeometry args={[1.58,.85]}/>
    <shaderMaterial uniforms={film.uniforms} toneMapped={false} vertexShader={filmVertex}
      fragmentShader={`
        varying vec2 vUV;
        uniform sampler2D art;
        uniform float uTime;
        void main(){
          float t=vUV.x,y=vUV.y;
          if(y<.075||y>.925){gl_FragColor=vec4(.023,.026,.032,1.);return;}
          float pan=sin(uTime*.13)*.018;
          vec3 look=texture2D(art,vec2(clamp(t+pan,0.,1.),y)).rgb;
          float grain=fract(sin((floor(t*511.)*173.+floor(y*301.)+floor(uTime*24.)*.37)*127.1)*43758.5453)-.5;
          gl_FragColor=vec4(look+grain*.022,1.);
        }`}/>
  </mesh>
}
function ContactShade({anchor}) {
  const [x,,z]=anchor
  return <mesh position={[x,.024,z]} rotation={[-Math.PI/2,0,0]}>
    <planeGeometry args={[.53,.39]}/>
    <shaderMaterial transparent depthWrite={false} toneMapped={false}
      vertexShader="varying vec2 coord; void main(){coord=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}"
      fragmentShader="varying vec2 coord; void main(){vec2 p=coord*2.0-1.0;float fade=1.0-smoothstep(0.06,1.0,dot(p,p));gl_FragColor=vec4(0.12,0.09,0.07,0.15*fade*fade);}"/>
  </mesh>
}
// Paint the call's readability tint at the scene's adaptive resolution. A
// full-viewport translucent DOM layer over WebGL can force WebKit's compositor
// to blend the entire phone screen at device resolution on every animation tick.
function CallTint(){
  return <mesh frustumCulled={false} renderOrder={10000}>
    <planeGeometry args={[2,2]}/>
    <shaderMaterial transparent depthTest={false} depthWrite={false} toneMapped={false}
      vertexShader="varying float y;void main(){y=1.0-uv.y;gl_Position=vec4(position.xy,0.0,1.0);}"
      fragmentShader={`
        varying float y;
        void main(){
          float top=mix(.86,.274,clamp(y/.23,0.0,1.0));
          top*=1.0-clamp((y-.23)/.19,0.0,1.0);
          float bottom=.50*clamp((y-.42)/.20,0.0,1.0)+.47*clamp((y-.62)/.38,0.0,1.0);
          gl_FragColor=vec4(.047,.079,.075,top+bottom);
        }`}/>
  </mesh>
}
function BlurredCallRoom(){
  const manifest=use(getManifest())
  const image=useTexture(modelUrl(manifest,manifest.call.background))
  useLayoutEffect(()=>{image.colorSpace=SRGBColorSpace;image.needsUpdate=true},[image])
  return <primitive object={image} attach="background"/>
}
function Pose({manifest,avatar,activity,speaking,preview,greeting,lowDetail,fastLighting,firstPass,call,leanCall}){
  const scene=activities[activity]??activities.room
  const anchor=manifest.room.anchors[scene.anchor]
  const male=avatar?.gender==='male'||avatar?.gender==='man'
  const pos=call?[...manifest.room.anchors.Anchor_Spawn.position]:preview?[0,0,0]:activity==='tea'?teaSeat:activity==='movie'?[movieSeat[0],movieSeat[1]+(male ? .019 : 0),movieSeat[2]]:[...anchor.position]
  let yaw=preview?.12:anchor.yawYRadians
  if(!preview&&activity==='room')yaw=.10
  if(!preview&&activity==='movie')yaw=Math.atan2(movieScreen.x-pos[0],movieScreen.z-pos[2])
  if(!preview&&activity==='tea')yaw=teaYaw
  if(call)yaw=0
  // In the close-up the audio envelope, not the fixed talk animation, owns the mouth.
  const clip=call?(call.greeting?'wave':'idle'):preview||activity==='room'?(speaking?'talk':'idle'):scene.clip
  return <group position={pos} rotation={[0,yaw,0]}>
    <Avatar avatar={avatar} clip={clip} speaking={speaking} manifest={manifest} station={call?'call':preview?'preview':activity} call={call} greeting={greeting} lowDetail={lowDetail} fastLighting={fastLighting} firstPass={firstPass} leanCall={leanCall}/>
  </group>
}
function Ready({notify}) {
  const frames=useRef(0)
  useLayoutEffect(()=>{frames.current=0;return ()=>notify(false)},[notify])
  useFrame(()=>{if(frames.current<2&&++frames.current===2){performance.mark('tykho:avatar-first-frame');notify(true)}})
  return null
}
function EveningWindow({manifest,revision}) {
  const texture=useTexture(modelUrl(manifest,manifest.room.windowView.file))
  useLayoutEffect(()=>{
    texture.colorSpace=SRGBColorSpace
    texture.needsUpdate=true
    revision.current.key++
  },[texture,revision])
  return <mesh position={[3.53,1.585,-.535]} rotation={[0,-Math.PI/2,0]}>
    <planeGeometry args={[2.17,1.49]}/>
    <meshBasicMaterial map={texture} toneMapped={false}/>
  </mesh>
}
function CapturePortrait({avatar,enabled}){
  const key=portraitKey(avatar), captured=useRef(''),due=useRef(Infinity)
  useEffect(()=>{
    due.current=enabled?performance.now()+240:Infinity
  },[key,enabled])
  useFrame(({gl,scene,camera})=>{
    if(!enabled||captured.current===key||performance.now()<due.current)return
    captured.current=key
    // Capture once with the current exact preset while the drawing buffer
    // still contains that frame. No preserveDrawingBuffer on the live canvas.
    gl.render(scene,camera)
    storePortrait(avatar,gl.domElement)
  })
  return null
}
function Backdrop({manifest,activity,revision,onLoaded}){
  useLayoutEffect(()=>{onLoaded(true);return ()=>onLoaded(false)},[onLoaded])
  return <>
    <RoomModel manifest={manifest} activity={activity} revision={revision}/>
    {manifest.room.windowView&&<Suspense fallback={null}><EveningWindow manifest={manifest} revision={revision}/></Suspense>}
    <LivingBackdrop/>
  </>
}
function Scene({avatar,activity,speaking,preview,world,roomAllowed,onFirstFrame,onLoaded,revision,contactShade,lowDetail,fastLighting,firstPass,call,leanCall}){
  const manifest=use(getManifest())
  return <>
    {!world&&!call&&<Platform simple={firstPass}/>}
    {roomAllowed&&<Suspense fallback={null}>
      <Backdrop manifest={manifest} activity={preview||call?'room':activity} revision={revision} onLoaded={onLoaded}/>
    </Suspense>}
    {world&&!preview&&!call&&activity==='movie'&&<MovieScreen/>}
    {world&&!call&&contactShade&&['room','cook','paint'].includes(activity)&&
      <ContactShade anchor={manifest.room.anchors[activities[activity].anchor].position}/>}
    <Pose manifest={manifest} avatar={avatar} activity={activity} speaking={speaking} preview={!world} greeting={call?Boolean(call.greeting):activity==='room'&&world} lowDetail={(world||call)&&lowDetail} call={call} fastLighting={fastLighting} firstPass={firstPass} leanCall={leanCall}/>
    <Ready notify={onFirstFrame}/>
    <CapturePortrait avatar={avatar} enabled={!call&&!world&&!fastLighting}/>
  </>
}
function Lights({movie,preview}) {
  const lightLayer=node=>node?.layers.enable(roomLayer)
  return <>
    <hemisphereLight ref={lightLayer} args={[movie?'#b4d2ec':'#fff2e0',movie?'#625467':'#89715d',movie?1.40:1.70]}/>
    <directionalLight ref={lightLayer} position={movie?[-3,5,4]:[-2.8,4.0,5.5]} color={movie?'#e4e9ff':'#fff4e8'} intensity={movie?1.48:1.98}/>
    {movie&&<pointLight ref={lightLayer} position={[movieScreen.x-.19,movieScreen.y+.04,movieScreen.z]} color='#b6d2fb' intensity={18} distance={7} decay={2}/>}
    <directionalLight ref={lightLayer} position={movie||preview?[3,2,-3]:[3,2.4,1.8]} color={movie||preview?'#b6d6ef':'#d7e5ef'} intensity={preview?1.35:movie?.85:.78}/>
  </>
}
function Platform({simple}){
  return <mesh position={[0,-.055,0]}>
    <cylinderGeometry args={[.53,.61,.105,48]}/>
    {simple?<meshBasicMaterial color='#6b8f82'/>:<meshStandardMaterial color='#6b8f82' roughness={.95}/>}
  </mesh>
}
class SceneBoundary extends Component {
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  render(){return this.state.failed?this.props.fallback:this.props.children}
}
function Fallback({t}) {
  return <div className="scene-unavailable" role="status">{t('3D недоступне. Чат і налаштування залишаються доступними.')}</div>
}

export default function Room({avatar,activity='room',speaking=false,preview=false,t=(key)=>key,activityLabel,call}){
  useLayoutEffect(()=>{
    // Start the GLB decode before the editor's canvas initializes. Only the
    // selected model files are passed to the same cache used by the renderer.
    void getManifest().then(manifest=>preloadAvatar(manifest,avatar)).catch(()=>{})
  },[avatar?.gender,avatar?.hair,avatar?.outfit])
  const [avatarReady,onFirstFrame]=useState(false)
  const [roomAllowed,setRoomAllowed]=useState(false)
  const [fullLighting,setFullLighting]=useState(false)
  useEffect(()=>{
    if(!avatarReady)return
    const timer=setTimeout(()=>setFullLighting(true),450)
    return ()=>clearTimeout(timer)
  },[avatarReady])
  const [roomLoaded,onLoaded]=useState(false)
  const revision=useRef({key:0,ready:false})
  const [roomPixelRatio,setRoomPixelRatio]=useState(pixelTiers[0])
  const [callPixelRatio,setCallPixelRatio]=useState(callPixelTiers[0])
  const [portrait,setPortrait]=useState(false)
  const inCall=Boolean(call)
  const pixelRatio=inCall?callPixelRatio:roomPixelRatio
  const setPixelRatio=inCall?setCallPixelRatio:setRoomPixelRatio
  useEffect(()=>{
    if(!avatarReady||!inCall&&preview&&!portrait)return
    let a,b
    a=requestAnimationFrame(()=>{b=requestAnimationFrame(()=>setRoomAllowed(true))})
    return ()=>{cancelAnimationFrame(a);cancelAnimationFrame(b)}
  },[avatarReady,preview,portrait,inCall])
  const wantsRoom=!inCall&&(!preview||portrait), world=wantsRoom&&roomLoaded
  const ready=avatarReady&&(!wantsRoom||world)
  useLayoutEffect(()=>{
    revision.current.ready=ready
    revision.current.key++
  },[ready])
  const touch=typeof window!=='undefined'&&window.matchMedia('(pointer:coarse)').matches
  const mobileRoom=touch&&!preview&&!globalThis.Capacitor?.isNativePlatform?.()
  // The static layer retains MSAA, but a second multisample pass for moving
  // objects costs too much on mobile WebKit. Keep the editor and desktop intact.
  // Keep the first render small and free of costly lighting shader variants.
  // The actual selected avatar is drawn before the portrait fades; normal
  // resolution, lighting and soft hair edges return after that first draw.
  const touchWeb=touch&&!globalThis.Capacitor?.isNativePlatform?.()
  const firstPass=(inCall||touchWeb)&&!fullLighting
  // The head and shoulders fill this frame; DPR alone cannot keep full PBR
  // shading above budget on slower WebKit devices. Keep the existing lightweight
  // avatar shader as a second quality lever without changing the model or morphs.
  const fastLighting=firstPass||(!world&&touch&&!fullLighting)||(mobileRoom&&((inCall&&pixelRatio<=.80)||(world&&pixelRatio<=.68)))
  const settings=inCall?callCamera:world?(preview?portraitCamera:(activities[activity]??activities.room)):previewCamera
  return <div className="companion-canvas" data-call-scene={inCall?'true':undefined} data-portrait-light={preview&&portrait?'room':undefined} data-avatar-ready={avatarReady?'true':'false'} data-scene-ready={ready?'true':'false'} style={{width:'100%',height:'100%',overflow:'hidden',position:'relative'}} role={preview?'group':'img'}
    aria-label={preview||inCall?t('Тривимірний персонаж'):activityLabel||t('3D-кімната')}>
    <SceneBoundary fallback={<Fallback t={t}/>}>
      <Canvas key={inCall?'call':mobileRoom?'mobile-room':'full'} camera={{position:settings.eye,fov:settings.fov,near:.08,far:30}} dpr={[inCall?callPixelTiers.at(-1):pixelTiers.at(-1),firstPass?(inCall?.50:.68):preview&&!inCall?pixelTiers[0]:pixelRatio]} shadows={false}
        style={{width:'100%',height:'100%',touchAction:'auto'}}
        gl={{alpha:false,antialias:!inCall&&!mobileRoom&&!touchWeb,powerPreference:'high-performance'}} fallback={<Fallback t={t}/>}>
        {inCall&&!firstPass&&<CallTint/>}
        <color attach="background" args={[inCall?'#514740':!world?'#36564e':'#625950']}/>
        {inCall&&<Suspense fallback={null}><BlurredCallRoom/></Suspense>}
        <MobileFrameBudget call={inCall} enabled={mobileRoom} ready={ready} onTier={setPixelRatio}/>
        {inCall?<CallFrame greeting={Boolean(call.greeting)}/>:<Frame settings={settings} revision={revision}/>}<Lights preview={!world||inCall} movie={world&&!preview&&!inCall&&activity==='movie'}/>
        <Suspense fallback={null}>
          <Scene call={call} avatar={avatar} activity={activity} speaking={inCall?call.phase==='speaking':speaking} preview={preview} world={world} roomAllowed={roomAllowed&&wantsRoom} onFirstFrame={onFirstFrame} onLoaded={onLoaded} revision={revision} contactShade={mobileRoom&&pixelRatio>1} lowDetail={mobileRoom&&pixelRatio<=.80} firstPass={firstPass} fastLighting={fastLighting} leanCall={inCall&&mobileRoom&&pixelRatio<=.54}/>
        </Suspense>
        {world&&(!preview||inCall)&&<StaticRoomPass revision={revision} focusDistance={inCall?.94:0}/>}
        {inCall&&import.meta.env.MODE==='review'&&<CallReviewFrames ready={ready}/>}
      </Canvas>
      {inCall?(avatarReady?null:<img className="scene-startup-portrait call-portrait" src={portraitSource(avatar)} alt=""/>):<SceneLoading ready={avatarReady} image={portraitSource(avatar)} t={t}/>}
    </SceneBoundary>
    {preview&&!inCall&&ready&&<button type="button" className="ic stage-home" aria-label={t('Великий план обличчя')}
      aria-pressed={portrait} title={t('Великий план обличчя')} onClick={()=>setPortrait(show=>!show)}>
      <ScanFace size={18} aria-hidden="true"/>
    </button>}
  </div>
}
