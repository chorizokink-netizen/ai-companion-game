import React, {Component, Suspense, use, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {Canvas, useFrame, useThree} from '@react-three/fiber'
import {useGLTF, useTexture} from '@react-three/drei'
import {LinearFilter, Mesh, OrthographicCamera, PlaneGeometry, Scene as ThreeScene,
  ShaderMaterial, SRGBColorSpace, Vector3, WebGLRenderTarget} from 'three'
import {ScanFace} from 'lucide-react'
import Avatar,{preloadAvatar} from './Avatar.jsx'
import SceneLoading from './SceneLoading.jsx'
import {StaticRoomPass,roomLayer} from './StaticRoomPass.jsx'
import {batchRoomFurniture} from './room-batches.js'
import {useRoomDesignAssets} from './roomDesignAssets.js'
import {mapRoomStyleRole,applyRoomStyle,roomBackdrops} from './room-style-materials.js'
import {roomLighting} from './roomDesign.js'
import {heightScale} from './avatarCustomization.js'
import {MobileFrameBudget,pixelTiers} from './MobileFrameBudget.jsx'
import {loadLifePack} from './lifePack.js'
import PetStage,{catHumanClip,useCatAsset} from './PetStage.jsx'
import {catReviewPose,isSofaPet} from './pet.js'
import {CinemaScenery,preloadActivity,TeaScenery} from './ActivitySet.jsx'

const latestReview=import.meta.env.VITE_V23_REVIEW==='1'||import.meta.env.VITE_V22_REVIEW==='1'||import.meta.env.VITE_V21_REVIEW==='1'

const modelUrl = (manifest,file) => `${import.meta.env.BASE_URL}models/${file}?v=${manifest.files?.[file]?.sha256?.slice(0,12) ?? manifest.schemaVersion}`
let manifestPromise
export function getManifest(){
  return manifestPromise ??= fetch(`${import.meta.env.BASE_URL}models/manifest.json?v=24`).then(r=>{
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
  movie: {anchor:'Anchor_MovieSeat', clip:'watch_movie',eye:[-1.10,1.20,3.21], focus:[-2.02,.81,.61], fov:56},
  cook:  {anchor:'Anchor_Cook', clip:'cook',         eye:[-.42,1.54,-2.66], focus:[2.15,.92,-2.13], fov:43},
  paint: {anchor:'Anchor_Paint', clip:'paint',       eye:[-1.67,1.56,2.62], focus:[1.35,.90,1.81], fov:42},
  game:  {anchor:'Anchor_BoardGame', clip:'board_game',eye:[.37,1.26,-1.92], focus:[-1.87,.74,-1.46], fov:43},
  tea:   {anchor:'Anchor_Tea', clip:'drink_tea',     eye:[1.66,1.39,.95], focus:[2.57,.99,-.98], fov:55},
}
const previewCamera = {eye:[.34,1.24,3.33],focus:[0,.90,0],fov:36}
// Close-up in the actual room, just in front of Anchor_Spawn. Match the
// standing avatar's eye level without using a short, distorting portrait lens.
const portraitCamera = {eye:[.062,1.654,2.823],focus:[-.158,1.618,2.06],fov:30}
const teaSeat = [2.20,.008,-1.17]
const teaYaw = -.16
const cookStation = [2.14,.008,-1.998]
const reviewV10=((latestReview||import.meta.env.VITE_V20_REVIEW==='1'||import.meta.env.VITE_V19_REVIEW==='1')||import.meta.env.VITE_V18_REVIEW==='1'||import.meta.env.VITE_V17_REVIEW==='1'||import.meta.env.VITE_V16_REVIEW==='1'||import.meta.env.VITE_V15_REVIEW==='1'||import.meta.env.VITE_V14_REVIEW==='1'||import.meta.env.VITE_V13_REVIEW==='1'||import.meta.env.VITE_V12_REVIEW==='1'||import.meta.env.VITE_V11_REVIEW==='1'||import.meta.env.VITE_V10_REVIEW==='1')?new URLSearchParams(location.search):null
const handCamera={eye:[1.65,1.44,-2.14],focus:[2.24,1.14,-2.425],fov:34}
const hairCamera={eye:[.009,1.754,2.52],focus:[-.157,1.688,2.07],fov:30}

const gestureCamera={eye:[.18,1.50,3.44],focus:[-.15,1.37,2.01],fov:36}
const physiqueCamera={eye:[0,.92,3.48],focus:[0,.92,0],fov:32}
const physiqueSideCamera={eye:[3.48,.92,0],focus:[0,.92,0],fov:32}
const nominalPortraitFront={eye:[-.16,1.65,2.825],focus:[-.16,1.62,2.02],fov:29}
const nominalPortraitThreeQuarter={eye:[.16,1.65,2.80],focus:[-.16,1.62,2.02],fov:29}
const reviewMaleMouth={eye:[-.116,1.579,2.638],focus:[-.116,1.551,2.14],fov:25}
const reviewMaleProfile={eye:[.735,1.635,2.117],focus:[-.158,1.614,2.117],fov:28}
const reviewMaleBeard={eye:[.22,1.586,2.738],focus:[-.158,1.565,2.09],fov:24}
const clothesCloseCamera={eye:[.63,1.15,2.38],focus:[0,1.06,0],fov:32}
const openHandCamera={eye:[.36,1.54,3.77],focus:[-.19,1.34,2.04],fov:38}
const windowDesignCamera={eye:[-.25,1.53,.22],focus:[3.34,1.36,-.46],fov:53}
const petCoatCamera={eye:[.88,1.03,2.86],focus:[.46,.202,1.62],fov:43}
const [cx,,cz]=catReviewPose
const petProofCameras={
  'sleep-top':{eye:[-1.76,1.55,1.83],focus:[-1.76,.171,1.93],fov:38},
  'sleep-side':{eye:[-2.02,.52,1.08],focus:[-1.77,.220,1.93],fov:48},
  'coat-front':{eye:[cx,.26,cz+1.00],focus:[cx,.180,cz+.165],fov:36},
  'coat-side':{eye:[cx+.97,.255,cz+.29],focus:[cx,.192,cz+.29],fov:37},
  'sleep-close':{eye:[-2.08,.82,1.21],focus:[-1.77,.223,1.92],fov:41},
  'pet-close':{eye:[-1.37,1.07,-.055],focus:[-2.38,.67,.47],fov:34},
}
const PET_CAMERAS={
  sleep:{eye:[-2.27,1.06,1.08],focus:[-1.75,.205,1.93],fov:36},
  walk:{eye:[1.66,1.33,3.42],focus:[.64,.42,1.90],fov:42},
  sofa:{eye:[-.67,1.42,-.19],focus:[-2.37,.84,.64],fov:42},
  pet:{eye:[-.84,1.25,-.28],focus:[-2.36,.82,.59],fov:40},
  rub:{eye:[1.20,1.15,3.26],focus:[-.02,.53,1.99],fov:43},
  play:{eye:[1.28,1.05,2.80],focus:[.40,.26,1.90],fov:39},
}
const decorCamera={eye:[2.45,1.66,1.52],focus:[-2.58,1.01,.57],fov:69}
const travelEye=new Vector3(),travelFocus=new Vector3(),travelLook=new Vector3(),tripEye=new Vector3()
function Frame({settings,revision,travel}) {
  const {size,camera}=useThree()
  const follow=useRef(false)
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
  useFrame((_,dt)=>{
    const point=travel?.current
    const lensPad=Math.max(0,.61-size.width/Math.max(1,size.height))*16
    if(point){
      // Ship a stable camera in direction of travel, away from the back wall.
      // Keep the whole body (and the floor under it) in the portrait frame.
      // Look around the easel and the coffee table instead of clipping the
      // foreground furniture or hiding the planted feet behind it.
      const offset=point.x<-.8?.18:point.x>1.54?.14:-.42
      const eyeZ=point.z>.31?point.z+2.66:Math.min(1.71,point.z+2.94)
      travelEye.set(Math.min(3.28,point.x+offset),1.89,eyeZ)
      travelFocus.set(point.x,.85,point.z)
      const alpha=1-Math.exp(-Math.min(dt,.07)*7.5)
      if(!follow.current){
        travelLook.copy(travelFocus);tripEye.copy(travelEye)
        follow.current=true
      }else{
        travelLook.lerp(travelFocus,alpha);tripEye.lerp(travelEye,alpha)
      }
      camera.position.copy(tripEye)
      camera.fov=Math.max(37,Math.min(60,106/Math.max(1.5,tripEye.distanceTo(travelLook))))+lensPad
      camera.lookAt(travelLook)
      camera.updateProjectionMatrix();camera.updateMatrixWorld()
      revision.current.dynamic=true
    }else if(follow.current){
      follow.current=false
      camera.position.set(...settings.eye);camera.lookAt(...settings.focus)
      camera.fov=settings.fov+lensPad
      camera.updateProjectionMatrix();camera.updateMatrixWorld()
      revision.current.dynamic=false
      revision.current.key++
    }
  },-.5)
  return null
}

const moveableFurniture=new Set(['Television','MediaConsole','BoardGame','GameTable','TeaChair','TeaCup','FloorLamp'])
function RoomModel({manifest,activity,revision,hasTea,theme,hasLamp}) {
  const gltf=useGLTF(modelUrl(manifest,manifest.room.file),false,true)
  const lm=useTexture(modelUrl(manifest,manifest.room.lightmap.file))
  const {camera,size}=useThree()
  const {scene,materials,geometry,styled}=useMemo(()=>{
    lm.colorSpace=SRGBColorSpace;lm.channel=manifest.room.lightmap.threeTextureChannel
    lm.flipY=manifest.room.lightmap.flipY;lm.minFilter=LinearFilter;lm.generateMipmaps=false;lm.needsUpdate=true
    const scene=gltf.scene.clone(true), clones=new Map(), matte=new Map(), styled=[]
    const localLight=(source,role)=>{
      const key=source.uuid+'|'+(role??'')
      if(!matte.has(key)){
        const original=gltf.materials[source.name]??source
        const lit=original.clone()
        lit.lightMap=null
        lit.roughness=Math.max(lit.roughness,.70)
        matte.set(key,lit)
        if(role)styled.push({role,target:lit,original})
      }
      return matte.get(key)
    }
    const originalRoomMaterial=new WeakMap()
    scene.traverse(m=>{
      if(!m.isMesh)return
      const apply=source=>{
        const role=mapRoomStyleRole(m,source)
        if(role==='Style_Curtain')return localLight(source,role)
        const key=source.uuid+'|'+(role??'')
        if(!clones.has(key)){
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
          clones.set(key,mat)
          if(role)styled.push({role,target:mat,original:source})
          originalRoomMaterial.set(mat,source)
        }
        return clones.get(key)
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
    return {scene,geometry,styled,materials:[...clones.values(),...matte.values()]}
  },[gltf.scene,lm])
  useEffect(()=>()=>{materials.forEach(m=>m.dispose());geometry.forEach(g=>g.dispose())},[materials,geometry])
  useLayoutEffect(()=>{
    // Put the TV and its cabinet on the same transform; their baked geometry
    // uses room-space coordinates. Keep the standing console on the floor.
    const movie=activity==='movie'
    const light=roomLighting[theme?.id]
    for(const target of styled)applyRoomStyle(target.target,theme?.swatches[target.role]??target.original)
    for(const material of materials)if(material.lightMap)material.lightMapIntensity=movie ? .88 : light?.bake??1.22
    const oldLamp=scene.getObjectByName('FloorLamp')
    if(oldLamp)oldLamp.visible=!hasLamp
    const delta=movieScreen.clone().setY(tvHome.y)
    for(const name of ['Television','MediaConsole']){
      const piece=scene.getObjectByName(name)
      if(!piece)continue
      piece.rotation.y=movie?movieScreenTurn:0
      if(movie)piece.position.copy(delta).sub(tvHome.clone().applyQuaternion(piece.quaternion))
      else piece.position.set(0,0,0)
    }
    const gameTable=scene.getObjectByName('GameTable')
    if(gameTable){
      const center=manifest.room.anchors.Anchor_BoardSurface.position[2]
      const advance=activity==='game'&&manifest.activities?.game?(manifest.activities.game.tableAdvance??0):-.17
      gameTable.position.z=center*(1-gameTable.scale.z)+advance
    }
    const oldBoard=scene.getObjectByName('BoardGame')
    if(oldBoard)oldBoard.visible=!(activity==='game'&&manifest.activities?.game)
    const legacySeat=scene.getObjectByName('TeaChair')
    if(legacySeat)legacySeat.visible=!(hasTea||activity==='tea'&&manifest.activities?.tea)
    const cupOnTable=scene.getObjectByName('TeaCup')
    if(cupOnTable)cupOnTable.visible=!(activity==='tea'&&manifest.activities?.tea)
    revision.current.key++
  },[scene,materials,styled,activity,revision,manifest,hasTea,theme,hasLamp])
  return <primitive object={scene} dispose={null}/>
}

function LivingBackdrop({theme,hasArt}){
  const colors=roomBackdrops[theme?.id]??{}

  const setLayer=node=>node?.traverse(o=>{if(o.isMesh)o.layers.set(roomLayer)})
  return <group ref={setLayer} position={[-3.52,1.4,.15]} rotation={[0,Math.PI/2,0]}>
    <mesh>
      <planeGeometry args={[6.02,2.8]}/>
      <meshStandardMaterial color={colors.wall??"#aca294"} roughness={.96}/>
    </mesh>
    <mesh position={[0,-1.333,.014]}>
      <boxGeometry args={[6.02,.134,.05]}/>
      <meshStandardMaterial color={colors.trim??"#9d7751"} roughness={.9}/>
    </mesh>
    {!hasArt&&<>
    <mesh position={[-.90,.43,.018]}>
      <boxGeometry args={[1.10,.57,.035]}/>
      <meshStandardMaterial color={colors.frame??"#584039"} roughness={.75}/>
    </mesh>
    <mesh position={[-.90,.43,.039]}>
      <planeGeometry args={[1.04,.51]}/>
      <meshStandardMaterial color={colors.canvas??"#cabba1"} roughness={.96}/>
    </mesh>
    <mesh position={[-.90,.43,.041]}>
      <planeGeometry args={[.70,.32]}/>
      <meshStandardMaterial color={colors.art??"#819395"} roughness={.92}/>
    </mesh>
    </>}
  </group>
}
function RoomDesignObjects({decor,theme,revision,movie,catAsleep=false}){
  const mounted=useMemo(()=>decor.map(({id,node,spec})=>({id,spec,object:node.clone(true)})),[decor])
  const greenery=useMemo(()=>theme?.greenery?.clone(true),[theme])
  useLayoutEffect(()=>{
    // Decor lives in the same static depth layer as the furniture, so it
    // correctly occludes the avatar and remains cheap on mobile.
    for(const {id,object} of mounted)object.traverse(o=>{
      if(o.isMesh)o.layers.set(roomLayer)
      if(id==='cat-bed'&&['Small wool cat toy','Loose twine toy tail'].includes(o.name))o.visible=!catAsleep
    })
    greenery?.traverse(o=>{if(o.isMesh)o.layers.set(roomLayer)})
    revision.current.key++
    return ()=>{revision.current.key++}
  },[mounted,greenery,revision,catAsleep])
  return <>
    {greenery&&<primitive object={greenery} dispose={null}/>}
    {mounted.map(({id,spec,object})=><group key={id} position={spec.position} rotation-y={spec.yaw}>
      <primitive object={object} dispose={null}/>
      {id==='lamp'&&<pointLight ref={node=>node?.layers.enable(roomLayer)} position={[0,1.45,0]}
        color="#ffdfb4" distance={2.2} intensity={movie?1.6:4.7} decay={2}/>}
    </group>)}
  </>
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
function anchorsFor(manifest,male){
  return Object.fromEntries(Object.entries(activities).map(([id,setting])=>{
    const anchor=manifest.room.anchors[setting.anchor]
    const pose=manifest.activities?.[id]?.pose
    const pos=pose?.world??(id==='tea'?teaSeat:id==='cook'&&manifest.activities?.cook?cookStation:
      id==='movie'?[movieSeat[0],movieSeat[1]+(male?.019:0),movieSeat[2]]:anchor.position)
    const yaw=pose?.yaw??(id==='room'?.10:id==='movie'?Math.atan2(movieScreen.x-pos[0],movieScreen.z-pos[2]):
      id==='tea'?teaYaw:anchor.yawYRadians)
    return [id,{x:pos[0],y:pos[1],z:pos[2],yaw}]
  }))
}
function Pose({manifest,avatar,activity,speaking,speechCue,preview,greeting,lowDetail,journey,travelling,pack,hasTea,faceEditor,petClip,seatedPet=false,petPhase,petStill=false,petReplay=0,petClock}){
  const male=avatar?.gender==='male'||avatar?.gender==='man'
  const anchors=useMemo(()=>anchorsFor(manifest,male),[manifest,male])
  const p=anchors[activity]??anchors.room
  const clip=preview||activity==='room'?(speaking?'talk':'idle'):activities[activity]?.clip
  const phase=seatedPet?(petStill?undefined:petPhase):reviewV10?.has('phase')?Number(reviewV10.get('phase')):undefined
  return <Avatar avatar={avatar} clip={clip} speaking={speaking} speechCue={speechCue} manifest={manifest}
    position={preview?[0,0,0]:[p.x,p.y,p.z]} yaw={preview?(reviewV10?.get('custom')?.startsWith('physique-')?0:.12):p.yaw}
    station={preview?'preview':activity} phase={phase} greeting={greeting} lowDetail={lowDetail}
    journey={journey?{...journey,anchors}:undefined} travelling={travelling} pack={pack} teaScenery={hasTea} faceEditor={faceEditor} petClip={petClip} seatedPet={seatedPet} petStill={petStill} petReplay={petReplay} petClock={petClock}
    reviewEmotion={reviewV10?.get('emotion')} reviewGesture={reviewV10?.get('gesture')}
    reviewFaceStill={((latestReview||import.meta.env.VITE_V20_REVIEW==='1'||import.meta.env.VITE_V19_REVIEW==='1')||import.meta.env.VITE_V18_REVIEW==='1'||import.meta.env.VITE_V17_REVIEW==='1'||import.meta.env.VITE_V16_REVIEW==='1'||import.meta.env.VITE_V15_REVIEW==='1'||import.meta.env.VITE_V14_REVIEW==='1')&&['sheet','slider','physique-front','physique-side','male-profile','male-beard','male-mouth'].includes(reviewV10?.get('custom'))}/>
}
function Ready({notify}) {
  const frames=useRef(0)
  useLayoutEffect(()=>{frames.current=0;return ()=>notify(false)},[notify])
  useFrame(()=>{if(frames.current<2&&++frames.current===2)notify(true)})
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
function Scene({avatar,activity,speaking,speechCue,preview,portrait,onReady,revision,contactShade,lowDetail,conversation,faceEditor,
  travel,onVisual,design,designEditing,onDesignStatus,designRetry,pet,petMode,petRetry,petReplay,onPetStatus,petPhase}){
  const manifest=use(getManifest())
  const catFile=!preview&&pet&&manifest.pet?.file
  const cat=useCatAsset(catFile?modelUrl(manifest,catFile):null,petRetry,onPetStatus)
  const focusedPet=activity==='room'&&!preview&&!designEditing&&!conversation&&cat&&petMode!=='ambient'
  const mode=focusedPet?petMode:'ambient'
  const petClock=useRef(null)
  const sceneDesign=useMemo(()=>mode==='sleep'&&!design?.decor?.includes('cat-bed')
    ?{...design,decor:[...(design?.decor??[]),'cat-bed']}:design,[design,mode])
  const {theme,decor,working,error}=useRoomDesignAssets(manifest,sceneDesign,designRetry,onDesignStatus)
  const coatReview=import.meta.env.VITE_V22_REVIEW==='1'&&Boolean(cat)&&
    ['coat-front','coat-side'].includes(reviewV10?.get('pet-focus'))
  const catSofa=focusedPet&&isSofaPet(mode)
  const catPace=catSofa?catHumanClip(cat,avatar?.gender):undefined
  const bedReady=mode!=='sleep'||decor.some(item=>item.id==='cat-bed')
  const legacy=preview||reviewV10?.has('phase')
  const [settled,setSettled]=useState(activity)
  const [travelling,setTravel]=useState(false)
  const [pack,setPack]=useState(null), [failed,setFailed]=useState(false)
  const [wantsTea,setWantsTea]=useState(false),[hasTea,setHasTea]=useState(false)
  const [wantsCinema,setWantsCinema]=useState(false)
  const requested=activities[activity]?activity:'room'
  const shown=legacy?requested:settled
  const visual=travelling||designEditing?'room':shown
  const male=avatar?.gender==='male'||avatar?.gender==='man'
  useEffect(()=>{
    // Optional stage files stay demand-loaded. This is just an early start
    // while feet are still walking, not a preload of any unselected stage.
    if(!legacy&&manifest.activities?.[requested]){
      preloadActivity(manifest,requested,male)
      if(requested==='tea')setWantsTea(true)
    }
    if(requested==='movie')setWantsCinema(true)
  },[legacy,manifest,requested,male])
  useEffect(()=>{
    if(preview||pack||failed||(!speaking&&!conversation&&requested===settled&&!reviewV10?.has('emotion')&&!reviewV10?.has('gesture')))return
    let current=true
    loadLifePack(manifest).then(value=>{if(current)setPack(value)}).catch(()=>{if(current)setFailed(true)})
    return ()=>{current=false}
  },[preview,manifest,requested,settled,speaking,conversation,pack,failed])
  const decorated=decor.map(item=>item.id).join(',')
  useLayoutEffect(()=>{onVisual(visual,travelling,theme?.id,decorated,working,error)},[onVisual,visual,travelling,theme,decorated,working,error])
  useLayoutEffect(()=>{revision.current.key++},[theme,revision,designEditing])
  const hasLamp=decor.some(item=>item.id==='lamp')
  const hasArt=decor.some(item=>item.id==='art')
  const onArrival=(to)=>{setSettled(to);setTravel(false);travel.current=null}
  const teaReady=React.useCallback(()=>setHasTea(true),[])
  const journey=legacy||catSofa?undefined:{requested,settled,onArrival,camera:travel,onTravel:setTravel,failed}
  useLayoutEffect(()=>{if(catSofa)travel.current=null},[catSofa,travel])
  return <>
    {preview&&!portrait?<Platform/>:<RoomModel manifest={manifest} activity={preview?'room':visual} revision={revision} hasTea={hasTea} theme={theme} hasLamp={hasLamp}/>}
    {(!preview||portrait)&&manifest.room.windowView&&<Suspense fallback={null}><EveningWindow manifest={manifest} revision={revision}/></Suspense>}
    {(!preview||portrait)&&<LivingBackdrop theme={theme} hasArt={hasArt}/>}
    {(!preview||portrait)&&<RoomDesignObjects decor={decor} theme={theme} revision={revision} movie={visual==='movie'} catAsleep={mode==='sleep'}/>}
    {!preview&&visual==='movie'&&<MovieScreen/>}
    {wantsCinema&&manifest.activities?.movie?.scenery?.length>0&&<SceneBoundary fallback={null}><Suspense fallback={null}><CinemaScenery manifest={manifest} male={male} style={theme?.swatches}/></Suspense></SceneBoundary>}
    {wantsTea&&<SceneBoundary fallback={null}><Suspense fallback={null}><TeaScenery manifest={manifest} onReady={teaReady} style={theme?.swatches}/></Suspense></SceneBoundary>}
    {contactShade&&!travelling&&['room','cook','paint'].includes(shown)&&
      <ContactShade anchor={manifest.room.anchors[activities[shown].anchor].position}/>}
    <group visible={!designEditing&&!coatReview}><Pose manifest={manifest} avatar={avatar} activity={catSofa?'movie':shown} speaking={speaking} speechCue={speechCue}
      preview={preview&&!portrait} greeting={!catSofa&&shown==='room'&&(!preview||portrait)} lowDetail={lowDetail}
      journey={journey} travelling={!catSofa&&travelling} pack={pack} hasTea={hasTea} faceEditor={faceEditor} petClip={catPace} seatedPet={Boolean(catSofa)} petStill={catSofa&&mode!=='pet'} petPhase={petPhase} petReplay={petReplay} petClock={mode==='pet'?petClock:undefined}/></group>
    {cat&&pet&&bedReady&&<PetStage asset={cat} coat={pet} mode={mode} replay={petReplay} phase={petPhase} petClock={petClock} visible={!designEditing} coatReview={coatReview}/>}
    <Ready notify={onReady}/>
  </>
}
function Lights({movie,preview,portrait,style,hairReference}) {
  const tvLight=useRef(null)
  const lightLayer=node=>node?.layers.enable(roomLayer)
  useFrame(({clock})=>{
    if(!tvLight.current)return
    const t=clock.elapsedTime
    tvLight.current.intensity=25+2.6*Math.sin(t*.72)+1.2*Math.sin(t*1.77)
  })
  if(hairReference)return <>
    <hemisphereLight ref={lightLayer} args={['#fff2e0','#89715d',1.70]}/>
    <directionalLight ref={lightLayer} position={[-2.8,4,5.5]} color='#fff4e8' intensity={1.98}/>
    <directionalLight ref={lightLayer} position={[3,2.4,1.8]} color='#d7e5ef' intensity={.78}/>
  </>
  if(portrait)return <>
    <hemisphereLight ref={lightLayer} args={['#f8f3eb','#83756b',1.28]}/>
    <directionalLight ref={lightLayer} position={[-1.95,3.55,4.70]} color='#fff7ef' intensity={1.53}/>
    <directionalLight ref={lightLayer} position={[2.60,2.15,3.20]} color='#edf1ed' intensity={.48}/>
    <directionalLight ref={lightLayer} position={[.92,2.46,-1.58]} color='#f1ddd1' intensity={.29}/>
  </>
  const theme=roomLighting[style]
  return <>
    <hemisphereLight ref={lightLayer} args={[movie?'#b4d2ec':theme?.hemi??'#f1eee9',movie?'#625467':theme?.ground??'#82756c',movie?1.40:theme?.ambient??1.70]}/>
    <directionalLight ref={lightLayer} position={movie?[-3,5,4]:[-2.8,4.0,5.5]} color={movie?'#e4e9ff':theme?.key??'#fff7f2'} intensity={movie?1.48:theme?.direct??1.98}/>
    {movie&&<pointLight ref={node=>{tvLight.current=node;lightLayer(node)}} position={[movieScreen.x-.19,movieScreen.y+.04,movieScreen.z]} color='#b6d2fb' intensity={25} distance={7} decay={2}/>}
    <directionalLight ref={lightLayer} position={movie||preview?[3,2,-3]:[3,2.4,1.8]} color={movie||preview?'#b6d6ef':theme?.fill??'#d7e5ef'} intensity={preview?1.35:movie?.85:theme?.secondary??.78}/>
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
function Fallback({t}) {
  return <div className="scene-unavailable" role="status">{t('3D недоступне. Чат і налаштування залишаються доступними.')}</div>
}

export default function Room({avatar,activity='room',speaking=false,speechCue,conversation=false,preview=false,faceEditor=false,t=(key)=>key,activityLabel,design,designAngle='living',designEditing=false,onDesignStatus,designRetry,pet,petMode='ambient',petRetry=0,petReplay=0,onPetStatus}){
  useLayoutEffect(()=>{
    // Start the GLB decode before the editor's canvas initializes. Only the
    // selected model files are passed to the same cache used by the renderer.
    if(preview)void getManifest().then(manifest=>preloadAvatar(manifest,avatar)).catch(()=>{})
  },[preview,avatar?.gender,avatar?.hair,avatar?.outfit])
  const travel=useRef(null)
  const [sceneView,setSceneView]=useState({id:activity,moving:false,theme:undefined,decorated:'',working:false,error:false})
  const onVisual=React.useCallback((id,moving,theme,decorated,working,error)=>setSceneView(old=>old.id===id&&old.moving===moving&&old.theme===theme&&old.decorated===decorated&&old.working===working&&old.error===error?old:{id,moving,theme,decorated,working,error}),[])
  const [ready,setReady]=useState(false)
  const revision=useRef({key:0,ready:false})
  const notify=React.useCallback(value=>{revision.current.ready=value;revision.current.key++;setReady(value)},[])
  const [pixelRatio,setPixelRatio]=useState(pixelTiers[0])
  const [manualPortrait,setPortrait]=useState(false)
  const portrait=manualPortrait||faceEditor
  const reviewCustom=((latestReview||import.meta.env.VITE_V20_REVIEW==='1'||import.meta.env.VITE_V19_REVIEW==='1')||import.meta.env.VITE_V18_REVIEW==='1'||import.meta.env.VITE_V17_REVIEW==='1'||import.meta.env.VITE_V16_REVIEW==='1'||import.meta.env.VITE_V15_REVIEW==='1'||import.meta.env.VITE_V14_REVIEW==='1')?reviewV10?.get('custom'):null
  const raisedPortrait=useMemo(()=>{
    const rise=1.57*(heightScale(avatar?.height)-1)
    const view=reviewCustom==='male-mouth'?reviewMaleMouth:reviewCustom==='male-profile'?reviewMaleProfile:reviewCustom==='male-beard'?reviewMaleBeard:
      reviewCustom==='slider'?nominalPortraitFront:faceEditor?nominalPortraitThreeQuarter:portraitCamera
    return rise?{...view,eye:view.eye.map((v,i)=>v+(i===1?rise:0)),
      focus:view.focus.map((v,i)=>v+(i===1?rise:0))}:view
  },[avatar?.height,faceEditor,reviewCustom])
  const touch=typeof window!=='undefined'&&window.matchMedia('(pointer:coarse)').matches
  const mobileRoom=touch&&!preview&&!globalThis.Capacitor?.isNativePlatform?.()
  // The static layer retains MSAA, but a second multisample pass for moving
  // objects costs too much on mobile WebKit. Keep the editor and desktop intact.
  const detail=reviewV10?.get('detail')
  const talkFrame=useMemo(()=>{
    if(!conversation||sceneView.moving)return null
    if(sceneView.id==='room')return gestureCamera
    const base=activities[sceneView.id]
    const anchor={
      movie:[-2.50,1.14,.84],cook:[2.13,1.58,-1.98],game:[-1.87,1.20,-1.09],
      tea:[2.23,1.19,-1.23],paint:[1.22,1.56,1.59],
    }[sceneView.id]
    const eye=base.eye.map((v,i)=>anchor[i]+(v-anchor[i])*.51)
    return {eye,focus:anchor,fov:36}
  },[conversation,sceneView])
  const gallery=!preview&&(designEditing||reviewCustom==='gallery'||reviewCustom==='decor')
  const petPhase=latestReview&&reviewV10?.has('pet-phase')?Number(reviewV10.get('pet-phase')):undefined
  const petProof=(import.meta.env.VITE_V23_REVIEW==='1'||import.meta.env.VITE_V22_REVIEW==='1')?petProofCameras[reviewV10?.get('pet-focus')]:null
  const petCamera=!preview&&pet&&petMode!=='ambient'&&activity==='room'&&!conversation&&!gallery
    ?(petProof??(latestReview&&reviewV10?.get('pet-focus')==='coat'?petCoatCamera:PET_CAMERAS[petMode==='purr'?'sofa':petMode])):null
  const settings=petCamera??(gallery?(designAngle==='window'?windowDesignCamera:decorCamera):preview?(portrait?(detail==='hair'?hairCamera:raisedPortrait):
    reviewCustom==='clothes'?clothesCloseCamera:reviewCustom==='physique-side'?physiqueSideCamera:
    ['physique','physique-front'].includes(reviewCustom)?physiqueCamera:previewCamera):
    (reviewV10?.has('emotion')||reviewCustom==='portrait'?raisedPortrait:reviewV10?.has('gesture')?(reviewV10.get('gesture')==='Chat_HandGesture'?openHandCamera:gestureCamera):
      detail==='hand'&&activity==='cook'?handCamera:talkFrame??(activities[sceneView.id]??activities.room)))
  return <div className="companion-canvas" data-pet-selected={preview?'none':pet??'none'} data-portrait-light={preview&&portrait?'room':undefined} data-scene-ready={ready?'true':'false'} data-room-style={sceneView.theme??'base'} data-room-decor={sceneView.decorated} data-room-assets={sceneView.error?'error':sceneView.working?'loading':'ready'} style={{width:'100%',height:'100%',overflow:'hidden',position:'relative'}} role={preview?'group':'img'}
    aria-label={preview?t('Тривимірний персонаж'):activityLabel||t('3D-кімната')}>
    <SceneBoundary fallback={<Fallback t={t}/>}>
      <Canvas key={mobileRoom?'mobile-room':'full'} camera={{position:settings.eye,fov:settings.fov,near:.08,far:30}} dpr={[pixelTiers.at(-1),preview?pixelTiers[0]:pixelRatio]} shadows={false}
        style={{width:'100%',height:'100%',touchAction:'auto'}}
        gl={{alpha:false,antialias:!mobileRoom,powerPreference:'high-performance'}} fallback={<Fallback t={t}/>}>
        <color attach="background" args={[preview&&!portrait?'#36564e':'#625950']}/>
        <MobileFrameBudget enabled={mobileRoom} ready={ready} onTier={setPixelRatio}/>
        <Frame settings={settings} revision={revision} travel={gallery?null:travel}/><Lights preview={preview&&!portrait} portrait={portrait} movie={!preview&&sceneView.id==='movie'} style={sceneView.theme} hairReference={import.meta.env.VITE_V17_REVIEW==='1'&&reviewCustom==='compare-hair'}/>
        <Suspense fallback={null}>
          <Scene avatar={avatar} activity={activity} speaking={speaking} speechCue={speechCue} conversation={conversation} travel={travel} onVisual={onVisual} design={design} designEditing={gallery} designRetry={designRetry} onDesignStatus={onDesignStatus} preview={preview} portrait={preview&&portrait} faceEditor={faceEditor} pet={pet} petMode={petMode} petRetry={petRetry} petReplay={petReplay} onPetStatus={onPetStatus} petPhase={petPhase} onReady={notify} revision={revision} contactShade={mobileRoom&&pixelRatio>1} lowDetail={mobileRoom&&pixelRatio<=.80}/>
        </Suspense>
        {!preview&&<StaticRoomPass revision={revision}/>}
      </Canvas>
      {!preview&&ready&&<span key={sceneView.id+sceneView.moving} className="station-dissolve" aria-hidden="true"/>}
      <SceneLoading ready={ready} t={t}/>
    </SceneBoundary>
    {preview&&ready&&!faceEditor&&<button type="button" className="ic stage-home" aria-label={t('Великий план обличчя')}
      aria-pressed={portrait} title={t('Великий план обличчя')} onClick={()=>setPortrait(show=>!show)}>
      <ScanFace size={18} aria-hidden="true"/>
    </button>}
  </div>
}
