import {Float32BufferAttribute} from 'three'

export const EMOTION_MORPHS=Object.freeze({
  joy:'Joy', thought:'Thought', sadness:'Sadness', surprise:'Surprise', shySmile:'ShySmile'
})
const parts=['Body','Brows','Lashes','Teeth','Beard']
const keys=Object.keys(EMOTION_MORPHS)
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

// The pack is a hidden shape-key carrier, not a second avatar. Sparse
// face keys are copied once onto the actor's current outfit-fitted mesh.
// Asset positions keep the unchanged Blender rest coordinates, so the
// transfer still works when an outfit removes unseen triangles and renumbers
// vertices. The live speech/blink arrays keep their existing references.
export function attachEmotionMorphs(actorScene,sharedScene,male=false){
  const sex=male?'Man':'Woman'
  const prefix=male?'Male':'Female'
  const bindings=[],mapped={}
  for(const part of parts){
    const from=sharedScene?.getObjectByName('FaceExpressions'+sex+part)
    const mesh=actorScene.getObjectByName(prefix+'_'+(part==='Beard'?'Beard_V6':part))
    if(!from?.geometry||!mesh?.geometry)continue
    const base=mesh.geometry,vertex=base.getAttribute('position')
    const carrier=from.geometry
    const mapping=locate(carrier,vertex)
    if(!mapping.length)continue
    const oldWeights=mesh.morphTargetInfluences
    const oldDictionary=mesh.morphTargetDictionary
    const weights=oldWeights??[]
    const aliases={...oldDictionary}
    const start=weights.length
    const positions=[...(base.morphAttributes.position??[])]
    const normals=[...(base.morphAttributes.normal??[])]
    while(positions.length<start)positions.push(scatter(null,[],vertex.count))
    while(normals.length<start)normals.push(scatter(null,[],vertex.count))
    const patched=base.clone()
    const weightIndices=[]
    for(const id of keys){
      const shape=EMOTION_MORPHS[id]
      const sourceIndex=from.morphTargetDictionary?.[shape]??carrier.morphAttributes.position.findIndex(a=>a.name===shape)
      if(sourceIndex<0)continue
      const position=scatter(carrier.morphAttributes.position[sourceIndex],mapping,vertex.count)
      const normal=scatter(carrier.morphAttributes.normal?.[sourceIndex],mapping,vertex.count)
      position.name=normal.name=shape
      positions.push(position);normals.push(normal)
      const index=weights.length
      aliases[shape]=index
      weights.push(0)
      weightIndices.push([id,index])
    }
    patched.morphAttributes.position=positions
    patched.morphAttributes.normal=normals
    patched.morphTargetsRelative=true
    mesh.geometry=patched
    mesh.morphTargetInfluences=weights
    mesh.morphTargetDictionary=aliases
    for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material])if(m)m.needsUpdate=true
    mapped[part]=mapping.length
    bindings.push({mesh,base,patched,weights,start,oldWeights,oldDictionary,weightIndices})
  }
  return {
    mapped,
    set(values){
      for(const row of bindings)for(const [id,index] of row.weightIndices)
        row.weights[index]=Math.min(1,Math.max(0,Number(values?.[id])||0))
    },
    dispose(){
      for(const {mesh,base,patched,weights,start,oldWeights,oldDictionary} of bindings.splice(0)){
        if(mesh.geometry===patched)mesh.geometry=base
        weights.length=start
        mesh.morphTargetInfluences=oldWeights
        mesh.morphTargetDictionary=oldDictionary
        patched.dispose()
      }
    },
  }
}
