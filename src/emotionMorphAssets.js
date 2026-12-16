import {Float32BufferAttribute} from 'three'

export const EMOTION_MORPHS=Object.freeze({
  joy:'Joy', thought:'Thought', sadness:'Sadness', surprise:'Surprise', shySmile:'ShySmile'
})
const parts=['Body','Brows','Lashes','Teeth','Beard','Eyes']
const layersByMesh=new WeakMap()
const cell=100000
const key=(x,y,z)=>`${x}:${y}:${z}`

function locate(carrier,dest){
  const source=carrier.getAttribute('position')
  const map=new Map(), mapping=[]
  for(let i=0;i<source.count;i++){
    const x=source.getX(i),y=source.getY(i),z=source.getZ(i)
    const address=key(Math.round(x*cell),Math.round(y*cell),Math.round(z*cell))
    if(!map.has(address))map.set(address,i)
  }
  for(let i=0;i<dest.count;i++){
    const x=dest.getX(i),y=dest.getY(i),z=dest.getZ(i)
    const row=map.get(key(Math.round(x*cell),Math.round(y*cell),Math.round(z*cell)))
    if(row!==undefined)mapping.push([i,row])
  }
  return mapping
}

function scatter(attribute,mapping,n){
  const data=new Float32Array(n*3)
  if(attribute)for(const [to,from] of mapping){
    data[to*3]=attribute.getX(from);data[to*3+1]=attribute.getY(from);data[to*3+2]=attribute.getZ(from)
  }
  return new Float32BufferAttribute(data,3)
}

function refresh(mesh,state){
  const base=state.base
  const previous=state.patched
  const weights=state.weights
  weights.length=state.start
  if(!state.layers.size){
    if(mesh.geometry===previous)mesh.geometry=base
    mesh.morphTargetInfluences=state.originalWeights
    mesh.morphTargetDictionary=state.originalDictionary
    layersByMesh.delete(mesh)
  }else{
    const vertex=base.getAttribute('position')
    const positions=[...(base.morphAttributes.position??[])]
    const normals=[...(base.morphAttributes.normal??[])]
    while(positions.length<state.start)positions.push(scatter(null,[],vertex.count))
    while(normals.length<state.start)normals.push(scatter(null,[],vertex.count))
    const patched=base.clone()
    const aliases={...state.originalDictionary}
    for(const layer of state.layers.values()){
      for(const row of layer){
        row.index=weights.length
        aliases[row.shape]=row.index
        weights.push(row.value)
        positions.push(row.position);normals.push(row.normal)
      }
    }
    patched.morphAttributes.position=positions
    patched.morphAttributes.normal=normals
    patched.morphTargetsRelative=true
    mesh.geometry=state.patched=patched
    mesh.morphTargetInfluences=weights
    mesh.morphTargetDictionary=aliases
  }
  for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material])if(m)m.needsUpdate=true
  previous?.dispose()
}

// Sparse Blender carriers can coexist or unmount in either order. The
// original live speech/blink arrays keep their identity and first indices;
// each add-on layer receives fresh slots after rebuilding affected meshes.
export function attachFaceMorphLayer(actorScene,sharedScene,male,carrierName,names,min=0){
  const sex=male?'Man':'Woman'
  const prefix=male?'Male':'Female'
  const bindings=[],mapped={}
  const token=Symbol(carrierName)
  for(const part of parts){
    const from=sharedScene?.getObjectByName(carrierName+sex+part)
    const mesh=actorScene.getObjectByName(prefix+'_'+(part==='Beard'?'Beard_V6':part))
    if(!from?.geometry||!mesh?.geometry)continue
    let state=layersByMesh.get(mesh)
    const base=state?.base??mesh.geometry
    const vertex=base.getAttribute('position')
    const carrier=from.geometry
    const mapping=locate(carrier,base.getAttribute('callRestPosition')??vertex)
    if(!mapping.length)continue
    const rows=[]
    for(const [id,shape] of Object.entries(names)){
      const sourceIndex=from.morphTargetDictionary?.[shape]??carrier.morphAttributes.position.findIndex(a=>a.name===shape)
      if(sourceIndex<0)continue
      const position=scatter(carrier.morphAttributes.position[sourceIndex],mapping,vertex.count)
      const normal=scatter(carrier.morphAttributes.normal?.[sourceIndex],mapping,vertex.count)
      const cover=carrierName==='FaceVisemes'&&part==='Body'&&/^(A|E|I|O|U)$/.test(id)
        ?base.getAttribute('callLipCover'):null
      if(cover)for(const [to] of mapping)
        position.setY(to,position.getY(to)+cover.getX(to))
      position.name=normal.name=shape
      rows.push({id,shape,position,normal,index:0,value:0})
    }
    if(!rows.length)continue
    if(!state){
      const originalWeights=mesh.morphTargetInfluences
      const originalDictionary=mesh.morphTargetDictionary
      const weights=originalWeights??[]
      state={base,originalWeights,originalDictionary,weights,start:weights.length,patched:null,layers:new Map()}
      layersByMesh.set(mesh,state)
    }
    state.layers.set(token,rows)
    refresh(mesh,state)
    mapped[part]=mapping.length
    bindings.push({mesh,state,rows})
  }
  return {
    mapped,
    set(values){
      for(const {state,rows} of bindings)for(const row of rows)
        state.weights[row.index]=row.value=Math.min(1,Math.max(min,Number(values?.[row.id])||0))
    },
    restore(){
      // Whole-array GLTF weight tracks can write beyond their original key
      // count once a sparse layer is appended. Restore only that layer.
      for(const {state,rows} of bindings)for(const row of rows)
        state.weights[row.index]=row.value
    },
    dispose(){
      for(const {mesh,state} of bindings.splice(0)){
        state.layers.delete(token)
        refresh(mesh,state)
      }
    },
  }
}

export function attachEmotionMorphs(actorScene,sharedScene,male=false){
  return attachFaceMorphLayer(actorScene,sharedScene,male,'FaceExpressions',EMOTION_MORPHS)
}
