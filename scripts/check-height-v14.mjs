import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {AnimationClip,AnimationMixer,Group,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {createAvatarHeight,normalizeHeightCm} from '../src/avatarHeight.js'

globalThis.ProgressEvent??=class ProgressEvent{}
globalThis.self??=globalThis
globalThis.createImageBitmap??=async()=>({width:1,height:1,close(){}})
const models=path.resolve('public/models')
const manifest=JSON.parse(await readFile(path.join(models,'manifest.json')))
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const load=async file=>{
  const data=await readFile(path.join(models,file))
  return loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'')
}
const life=(await load('activities/life-v12.glb')).animations
const point=(node)=>node.getWorldPosition(new Vector3())
const distanceXZ=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const pivotAt=s=>s*s*s*(s*(6*s-15)+10)
const max={walkingFootHorizontal:0,seatedFootHorizontal:0,seatedFootY:0,
  wristContact:0,tableElbowContact:0,propDrift:0,meshHeightError:0,seatedHandoff:0}

for(const sex of ['woman','man']){
  const spec=manifest.characters[sex], model=await load(spec.file)
  const scene=model.scene
  // Use the real glTF body and inverse bind matrices, not a mock rig.
  const body=scene.getObjectByName(spec.bodyMesh)
  const bones=new Map(body.skeleton.bones.map(b=>[b.name,b]))
  const actor={scene,bones}
  const controller=createAvatarHeight(actor)
  const root=new Group()
  root.add(scene)
  const mx=new AnimationMixer(scene)
  const get=n=>point(bones.get(n))
  const pos=(i)=>body.localToWorld(body.getVertexPosition(i,new Vector3()))
  const clipUse=(source,nodes=new Set())=>new AnimationClip(source.name,source.duration,source.tracks.filter(t=>{
    const [target,property]=t.name.split('.')
    return nodes.has(target)||bones.has(target)&&(property==='quaternion'||(property==='position'&&['Hips','Root'].includes(target)))
  }))
  const simulate=(src,time,height,opt)=>{
    controller.restore()
    mx.setTime(time)
    controller.apply(height,opt)
    root.updateMatrixWorld(true)
  }
  const clips=['walk_v12','pivot_left_v12','pivot_right_45_v12']
  const tracked=['L_Foot','R_Foot','L_Hand','R_Hand','L_Forearm','R_Forearm','Hips','Head']
  for(const name of clips){
    const source=clipUse(life.find(clip=>clip.name===name))
    const action=mx.clipAction(source).play()
    const options={station:'room',moving:true}
    for(let i=0;i<31;i++){
      const u=i/31,t=source.duration*u
      root.position.z=name==='walk_v12'?.88*t:0
      root.rotation.y=name==='walk_v12'?0:(name.includes('left')?-Math.PI/2:Math.PI/4)*pivotAt(u)
      simulate(source,t,175,options)
      const feet=['L_Foot','R_Foot'].map(get)
      const vertex=pos(1200)
      for(const h of [166,184]){
        simulate(source,t,h,options)
        const next=['L_Foot','R_Foot'].map(get)
        const vd=pos(1200)
        for(let j=0;j<2;j++)max.walkingFootHorizontal=Math.max(max.walkingFootHorizontal,distanceXZ(feet[j],next[j]))
        max.meshHeightError=Math.max(max.meshHeightError,distanceXZ(vertex,vd),Math.abs(vertex.y*h/175-vd.y))
      }
    }
    action.stop()
  }
  root.position.set(0,0,0)
  root.rotation.y=0
  for(const station of ['cook','game','tea','movie']){
    const activity=manifest.activities[station]
    const male=sex==='man'
    const glb=await load((male&&activity.maleFile)||activity.file)
    const raw=(await load((male&&activity.maleMotion)||activity.motion)).animations[0]
    const props=[...Object.keys(activity.fixed),...(activity.local??[]),...(activity.scenery??[]),...activity.attached].map(n=>glb.scene.getObjectByName(n))
    assert.ok(props.every(Boolean),station+' missing prop')
    scene.add(...props)
    assert.ok(props.every(n=>n.parent===scene),'fixture left the metric mixer frame')
    const source=clipUse(raw,new Set(activity.attached))
    const action=mx.clipAction(source).play()
    const seated=station!=='cook'
    for(let i=0;i<33;i++){
      const t=source.duration*i/33,opt={station}
      simulate(source,t,175,opt)
      const baseline=Object.fromEntries(tracked.map(n=>[n,get(n)]))
      const fixture=props.map(point)
      for(const h of [166,184]){
        simulate(source,t,h,opt)
        const height=normalizeHeightCm(h)/175
        for(const n of ['L_Hand','R_Hand'])max.wristContact=Math.max(max.wristContact,baseline[n].distanceTo(get(n)))
        for(const n of ['L_Foot','R_Foot']){
          const now=get(n)
          if(seated)max.seatedFootHorizontal=Math.max(max.seatedFootHorizontal,distanceXZ(baseline[n],now))
          if(seated)max.seatedFootY=Math.max(max.seatedFootY,Math.abs(baseline[n].y*height-now.y))
        }
        if(station==='game')for(const n of ['L_Forearm','R_Forearm'])max.tableElbowContact=Math.max(max.tableElbowContact,baseline[n].distanceTo(get(n)))
        props.forEach((p,j)=>max.propDrift=Math.max(max.propDrift,point(p).distanceTo(fixture[j])))
      }
    }
    if(seated){
      const transition=clipUse(life.find(clip=>clip.name==='sit_'+station+(sex==='man'&&station!=='tea'?'_man':'')+'_v12'))
      const applyTransition=mx.clipAction(transition)
      const opts={station,moving:true}
      for(const h of [166,184]){
        action.reset().play()
        simulate(source,0,h,{station})
        const baseline=Object.fromEntries(tracked.map(n=>[n,get(n)]))
        action.stop()
        applyTransition.reset().play()
        simulate(transition,transition.duration-.000001,h,opts)
        for(const n of tracked)max.seatedHandoff=Math.max(max.seatedHandoff,baseline[n].distanceTo(get(n)))
        applyTransition.stop()
      }
    }
    action.stop()
    for(const obj of props)obj.removeFromParent()
  }
}
const mm=Object.fromEntries(Object.entries(max).map(([k,v])=>[k,Math.round(v*100000)/100]))
console.log('Avatar height contact checks, maximum movement in mm:',mm)
assert.ok(mm.walkingFootHorizontal<.01,'height changed planted walk and pivot XZ')
assert.ok(mm.seatedFootHorizontal<4&&mm.seatedFootY<4,'height disturbed a seated sole')
assert.ok(mm.wristContact<5,'height detached a held item')
assert.ok(mm.tableElbowContact<5,'height detached the table supports')
assert.ok(mm.propDrift<.01,'height displaced a room fixture or prop animation')
assert.ok(mm.meshHeightError<.01,'height broke initial skeleton skinning and inverse binds')

assert.ok(mm.seatedHandoff<2,'height broke the transition-to-activity match')
