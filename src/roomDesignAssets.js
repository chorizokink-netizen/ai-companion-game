import {useEffect,useMemo,useState} from 'react'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {normalizeRoomDesign} from './roomDesign.js'

const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const pending=new Map()
function readRoomAsset(manifest,file){
  const revision=manifest.files?.[file]?.sha256?.slice(0,12)
  if(!file||!revision)return Promise.reject(Error('Missing room asset'))
  const url=import.meta.env.BASE_URL+'models/'+file+'?v='+revision
  if(!pending.has(url))pending.set(url,loader.loadAsync(url).catch(err=>{
    pending.delete(url)
    throw err
  }))
  return pending.get(url)
}

function palette(scene){
  const swatches={}
  scene.getObjectByName('StyleSwatches')?.traverse(mesh=>{
    if(!mesh.isMesh)return
    for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material])swatches[material.name]=material
  })
  if(!swatches.Style_Wall||!swatches.Style_Floor0||!swatches.Style_Sofa||!swatches.Style_Curtain)
    throw Error('Incomplete room style palette')
  return swatches
}

/** No calls for a neutral room. Each selection is cached by immutable URL.
 * Stale promises cannot apply over a newer click or resurrect removed decor. */
export function useRoomDesignAssets(manifest,value,revision,onStatus){
  const choice=useMemo(()=>normalizeRoomDesign(value),[value])
  const [theme,setTheme]=useState(null)
  const [models,setModels]=useState({})
  const [styleState,setStyleState]=useState({id:null,pending:false,error:false})
  const [decorState,setDecorState]=useState({})
  useEffect(()=>{
    let current=true
    const id=choice.style
    if(!id){setTheme(null);setStyleState({id:null,pending:false,error:false});return}
    const file=manifest.roomDesign?.styles[id]
    setStyleState({id,pending:true,error:false})
    readRoomAsset(manifest,file).then(({scene})=>{
      const swatches=palette(scene)
      if(!current)return
      setTheme({id,swatches,greenery:scene.getObjectByName('StylePlantDecor')??null})
      setStyleState({id,pending:false,error:false})
    }).catch(()=>{
      if(current)setStyleState({id,pending:false,error:true})
    })
    return ()=>{current=false}
  },[manifest,choice.style,revision])
  const selected=choice.decor.join(',')
  useEffect(()=>{
    let current=true
    const ids=selected?selected.split(','):[]
    for(const id of ids){
      const spec=manifest.roomDesign?.decor[id]
      setDecorState(old=>({...old,[id]:{pending:true,error:false}}))
      readRoomAsset(manifest,spec?.file).then(({scene})=>{
        const node=scene.getObjectByName(spec.node)
        if(!node)throw Error('Missing selected decor root '+id)
        if(!current)return
        setModels(old=>({...old,[id]:{node,spec}}))
        setDecorState(old=>({...old,[id]:{pending:false,error:false}}))
      }).catch(()=>{
        if(current)setDecorState(old=>({...old,[id]:{pending:false,error:true}}))
      })
    }
    return ()=>{current=false}
  },[manifest,selected,revision])
  const found=useMemo(()=>choice.decor.flatMap(id=>models[id]?[{id,...models[id]}]:[]),[choice.decor,models])
  const styleError=styleState.id===choice.style&&styleState.error
  const working=Boolean(choice.style&&(styleState.id!==choice.style||styleState.pending)||
    choice.decor.some(id=>!decorState[id]||decorState[id].pending))
  const error=Boolean(styleError||choice.decor.some(id=>decorState[id]?.error))
  useEffect(()=>onStatus?.({pending:working,error}),[working,error,onStatus])
  return {theme:choice.style?theme:null,decor:found,working,error}
}
