import React,{Component,Suspense,use,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {Canvas,useFrame,useThree} from '@react-three/fiber'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import Avatar from './Avatar.jsx'
import {heightScale} from './avatarCustomization.js'
import {getManifest} from './Room.jsx'
import {loadMaleAgeMap} from './maleAgeFinish.js'
import {MobileFrameBudget,callPixelTiers} from './MobileFrameBudget.jsx'
import {callBeats} from './callPresence.js'
import {visemeNames} from './ai/visemes.js'
import SceneLoading from './SceneLoading.jsx'

const scenes={
  day:{bg:'#526965',mist:'#869387',screen:'#e9f9ff',screenPower:1.55,key:'#fff0db',keyPower:1.58,keyAt:[-.9,2.1,1.15],rim:'#d8ebff',rimPower:.47,hemisphere:.83},
  evening:{bg:'#4a3831',mist:'#7b5d46',screen:'#e3eeff',screenPower:1.56,key:'#ffd3a0',keyPower:1.30,keyAt:[-.80,1.89,.8],rim:'#f7c997',rimPower:.56,hemisphere:.65},
  night:{bg:'#202b40',mist:'#3c4d6c',screen:'#bacfff',screenPower:1.92,key:'#ffd0a1',keyPower:.46,keyAt:[-.80,1.92,.8],rim:'#8199e0',rimPower:.55,hemisphere:.41},
}
const labels={
  uk:{name:'Освітлення дзвінка',day:'День біля вікна',evening:'Вечір з лампою',night:'Ніч з екраном'},
  pl:{name:'Oświetlenie rozmowy',day:'Dzień przy oknie',evening:'Wieczór z lampą',night:'Noc przy ekranie'},
  en:{name:'Call lighting',day:'Window daylight',evening:'Evening lamp',night:'Night screen'},
}
export const safeCallLight=value=>Object.hasOwn(scenes,value)?value:'evening'
export function CallLightPicker({value,lang,onChange}){
  const copy=labels[lang]??labels.uk
  return <select className="call-light-picker" aria-label={copy.name} title={copy.name} value={value}
    onChange={event=>onChange(safeCallLight(event.target.value))}>
    {Object.keys(scenes).map(k=><option key={k} value={k}>{copy[k]}</option>)}
  </select>
}

const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const callBundles=new Map()
function readCallBundle(manifest,male){
  const spec=manifest.call??{}
  const unpack=file=>{
    const f=manifest.files[file]
    return file&&f?import.meta.env.BASE_URL+'models/'+file+'?v='+f.sha256.slice(0,12):null
  }
  const key=unpack(spec.faceAtlas?.[male?'man':'woman'])
  const motion=unpack(spec.motion),visemes=unpack(spec.visemes)
  const expressions=unpack(spec.expressions?.[male?'man':'woman'])
  const surface=unpack(spec.surface?.[male?'man':'woman'])
  const brow=male?unpack(spec.browFibres):null
  const id=[key,motion,visemes,expressions,surface,brow,male].join('|')
  if(!callBundles.has(id))callBundles.set(id,Promise.all([
    key?loadMaleAgeMap(key).catch(()=>null):null,
    motion?loader.loadAsync(motion).catch(()=>null):null,
    visemes?loader.loadAsync(visemes).catch(()=>null):null,
    expressions?loader.loadAsync(expressions).catch(()=>null):null,
    surface?fetch(surface).then(r=>r.ok?r.json():null).catch(()=>null):null,
    brow?loadMaleAgeMap(brow).catch(()=>null):null,
  ]))
  return callBundles.get(id)
}
function Camera({rise,detail}){
  const {camera,size}=useThree()
  useLayoutEffect(()=>{
    // Half a metre from the face: camera at eye level, look down only far
    // enough to leave shoulders and a little headroom in the video tile.
    if(detail==='hair'||detail==='eyes'||detail==='neck'){
      const [y,z,fov]=detail==='hair'?[1.681,.520,28]:detail==='eyes'?[1.626,.408,29]:[1.450,.540,31]
      camera.position.set(.007,y+.035+rise,z)
      camera.lookAt(0,y+rise,.105)
      camera.fov=fov
    }else if(detail==='mouth'){
      camera.position.set(.007,1.572+rise,.487)
      camera.lookAt(0,1.557+rise,.098)
      camera.fov=27
    }else{
      camera.position.set(-.026,1.655+rise,.741)
      camera.lookAt(-.023,1.545+rise,.04)
      camera.fov=43+Math.max(0,.68-size.width/Math.max(1,size.height))*11
    }
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  },[camera,rise,detail,size.width,size.height])
  return null
}
function Lights({light,rise,locked}){
  const screen=useRef(null),key=useRef(null),clock=useRef(0)
  useFrame((_,dt)=>{
    clock.current+=Math.min(.066,dt)
    const t=clock.current
    const ev=locked?1:1+.018*Math.sin(.82*t)+.010*Math.sin(.23*t+1.6)
    if(screen.current)screen.current.intensity=light.screenPower*ev
    if(key.current)key.current.intensity=light.keyPower*(1+(ev-1)*.52)
  })
  return <>
    <hemisphereLight args={['#fff1e0','#676373',light.hemisphere]}/>
    <directionalLight ref={screen} position={[.24,1.94+rise,2.24]} color={light.screen} intensity={light.screenPower}/>
    <directionalLight ref={key} position={[light.keyAt[0],light.keyAt[1]+rise,light.keyAt[2]]} color={light.key} intensity={light.keyPower}/>
  </>
}
function CallAvatar({avatar,speaking,speechCue,onReady,review,beat,onBeatEnd}){
  const manifest=use(getManifest())
  const [detail,motions,visemes,emotion,surface,brow]=use(readCallBundle(manifest,avatar?.gender==='male'))
  // The fitted sports knit has a closed collar for the eye-level video
  // crop. Keep the saved room wardrobe, user tint, build and hairstyle.
  const callAvatar={...avatar,outfit:manifest.call?.portraitOutfit??avatar.outfit}
  return <Avatar avatar={callAvatar} call={true} callTexture={detail} callMotions={motions} callVisemes={visemes} callSurface={surface} callBrow={brow} callBeat={beat} onCallBeatEnd={onBeatEnd}
    station="call" clip="idle" manifest={manifest} speaking={speaking} speechCue={speechCue}
    pack={emotion} reviewEmotion={review?.emotion} callReview={review} onReady={onReady} greeting/>
}
function FrameAudit({ready}){
  const sample=useRef({elapsed:0,frames:0,last:-1})
  useFrame(({gl},dt)=>{
    if(!ready||document.visibilityState==='hidden'||dt>1){sample.current.elapsed=sample.current.frames=0;return}
    const a=sample.current
    a.elapsed+=dt
    if(a.last!==gl.info.render.frame&&gl.info.render.calls>0)a.frames++
    a.last=gl.info.render.frame
    if(a.elapsed>1.0){
      gl.domElement.dataset.callFps=(a.frames/a.elapsed).toFixed(1)
      gl.domElement.dataset.callDpr=gl.getPixelRatio().toFixed(2)
      gl.domElement.dataset.callSamples=String(gl.getContext().getParameter(gl.getContext().SAMPLES))
      a.elapsed=0;a.frames=0
    }
  })
  return null
}
class CallBoundary extends Component{
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  render(){return this.state.failed?this.props.fallback:this.props.children}
}
const reviewDetails=new Set(['mouth','hair','eyes','neck'])
const reviewQuery=import.meta.env.VITE_V24_REVIEW==='1'?new URLSearchParams(location.search):null
export default function CallStage({avatar,speaking=false,speechCue,light='evening',beat,onBeatEnd,t}){
  const [ready,setReady]=useState(false)
  const [cameraAssets,setCameraAssets]=useState({})
  useEffect(()=>{
    let live=true
    getManifest().then(m=>{
      const url=k=>m.call?.[k]&&m.files?.[m.call[k]]?
        'url("'+new URL(import.meta.env.BASE_URL+'models/'+m.call[k]+'?v='+m.files[m.call[k]].sha256.slice(0,12),document.baseURI).href+'")':undefined
      if(live)setCameraAssets({'--call-room':url('roomPlate'),'--call-grain':url('grain')})
    }).catch(()=>{})
    return()=>{live=false}
  },[])
  const [baseTier]=useState(()=>globalThis.matchMedia?.('(max-height: 740px)')?.matches?1:0)
  const [tier,setTier]=useState(callPixelTiers[baseTier])
  const rise=1.57*(heightScale(avatar?.height)-1)
  const selected=safeCallLight(reviewQuery?.get('call-light')||light)
  const lighting=scenes[selected]
  const [review,setReview]=useState(()=>{
    if(!reviewQuery)return null
    const name=reviewQuery.get('mouth')
    return {mouth:visemeNames.includes(name)?name:null,phase:reviewQuery.has('call-phase')?Number(reviewQuery.get('call-phase')):undefined,
      beat:callBeats.includes(reviewQuery.get('call-beat'))?reviewQuery.get('call-beat'):null,emotion:reviewQuery.get('call-emotion'),detail:reviewQuery.get('call-detail'),talking:reviewQuery.get('call-speaking')==='1'}
  })
  useEffect(()=>{
    if(import.meta.env.VITE_V24_REVIEW!=='1')return
    const receive=({detail:d})=>setReview({mouth:visemeNames.includes(d?.mouth)?d.mouth:null,
      phase:Number.isFinite(d?.phase)?d.phase:undefined,beat:callBeats.includes(d?.beat)?d.beat:null,emotion:d?.emotion??null,
      detail:reviewDetails.has(d?.detail)?d.detail:null,talking:d?.talking===true})
    window.addEventListener('tykho:call-review',receive)
    return()=>window.removeEventListener('tykho:call-review',receive)
  },[])
  const notify=useCallback(()=>setReady(true),[])
  const options=useMemo(()=>({alpha:true,antialias:baseTier===0,powerPreference:'high-performance'}),[baseTier])
  const fallback=<div className="scene-unavailable" role="status">{t('3D недоступне. Чат і налаштування залишаються доступними.')}</div>
  const talking=speaking||review?.talking
  const locked=Number.isFinite(review?.phase)
  return <div className="companion-canvas call-canvas" data-call-light={selected} data-scene-ready={ready?'true':'false'}
    style={{...cameraAssets,'--call-bg':lighting.bg,'--call-mist':lighting.mist}} role="img" aria-label={t('Тривимірний персонаж')}>
    <CallBoundary fallback={fallback}>
      <Canvas camera={{near:.07,far:12}} dpr={locked?1:[.50,tier]} gl={options} fallback={fallback}>
        <Camera rise={rise} detail={review?.detail}/>
        <Lights light={lighting} rise={rise} locked={locked}/>
        <MobileFrameBudget enabled={!locked} ready={ready} onTier={setTier} call startingTier={baseTier}/>
        {import.meta.env.VITE_V24_REVIEW==='1'&&<FrameAudit ready={ready}/>}
        <Suspense fallback={null}><CallAvatar avatar={avatar} speaking={talking} speechCue={speechCue} onReady={notify} review={review} beat={beat} onBeatEnd={onBeatEnd}/></Suspense>
      </Canvas>
      <i className="call-grain" aria-hidden="true"/>
      <SceneLoading ready={ready} t={t}/>
      {ready&&<span className="call-activity" aria-hidden="true">{t(talking?'Говорить':'Слухає')}</span>}
    </CallBoundary>
  </div>
}
