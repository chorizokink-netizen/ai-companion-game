import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'

const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const files=new Map()
export function loadLifePack(manifest){
  const file=manifest.life?.file
  if(!file)return Promise.reject(Error('Missing shared life pack'))
  const url=import.meta.env.BASE_URL+'models/'+file+'?v='+manifest.files[file].sha256.slice(0,12)
  if(!files.has(url))files.set(url,loader.loadAsync(url).catch(err=>{files.delete(url);throw err}))
  return files.get(url)
}
