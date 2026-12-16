import {Group,Matrix4,Quaternion,Vector3} from 'three'

export const AVATAR_BASE_HEIGHT_CM=175
export const AVATAR_MIN_HEIGHT_CM=166
export const AVATAR_MAX_HEIGHT_CM=184
export function normalizeHeightCm(value){
  const n=typeof value==='number'||(typeof value==='string'&&value.trim())?Number(value):NaN
  return Number.isFinite(n)?Math.min(AVATAR_MAX_HEIGHT_CM,Math.max(AVATAR_MIN_HEIGHT_CM,n)):AVATAR_BASE_HEIGHT_CM
}
const seatStations=new Set(['game','movie','tea'])
const handStations=new Set(['game','movie','tea','cook','paint'])
const smooth=(a,b,x)=>{
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)))
  return t*t*(3-2*t)
}

function makeChain(bones,side,parts){
  const joints=parts.map(part=>bones.get(side+'_'+part))
  if(joints.some(bone=>!bone))return null
  return {a:joints[0],b:joints[1],c:joints[2],
    p0:new Vector3(),p1:new Vector3(),p2:new Vector3(),target:new Vector3(),
    elbow:new Vector3(),endOrientation:new Quaternion()}
}

/**
 * Height fitting for the already authored Blender clips. Only avatar
 * geometry/skeleton enters the vertical affine; ActivitySet props and room
 * geometry remain under the mixer root with their original metric units.
 * The authored ankle footprint remains unchanged for arbitrary walk yaw.
 */
export function createAvatarHeight(actor){
  const {scene,bones}=actor
  const scope=new Group()
  const original=[...scene.children]
  scope.name='AvatarHeightScope'
  scene.add(scope)
  scope.add(...original)

  const hips=bones.get('Hips')
  const arms=['L','R'].map(side=>makeChain(bones,side,['UpperArm','Forearm','Hand'])).filter(Boolean)
  const legs=['L','R'].map(side=>makeChain(bones,side,['Thigh','Shin','Foot'])).filter(Boolean)
  const cache=new Map()
  for(const chain of [...arms,...legs])for(const bone of [chain.a,chain.b,chain.c])
    if(!cache.has(bone))cache.set(bone,{p:new Vector3(),q:new Quaternion(),changed:false})
  const inv=new Matrix4(), frame=new Matrix4()
  const hip=new Vector3(), v=new Vector3(), w=new Vector3(), f=new Vector3()
  const world=new Vector3(), here=new Vector3(), at=new Vector3(), delta=new Quaternion()
  const parentQ=new Quaternion(), q=new Quaternion(), s=new Vector3()

  function save(bone){
    const ref=cache.get(bone)
    if(ref.changed)return
    ref.p.copy(bone.position);ref.q.copy(bone.quaternion);ref.changed=true
  }
  function restore(){
    for(const [bone,ref] of cache)if(ref.changed){
      bone.position.copy(ref.p);bone.quaternion.copy(ref.q);ref.changed=false
    }
  }
  function readPoint(bone,out) {
    return out.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(inv)
  }
  function readRotation(bone,out){
    frame.multiplyMatrices(inv,bone.matrixWorld).decompose(world,out,s)
    return out
  }
  function aim(bone,from,to){
    if(from.lengthSq()<1e-10||to.lengthSq()<1e-10)return
    save(bone)
    readRotation(bone.parent,parentQ)
    delta.setFromUnitVectors(from.normalize(),to.normalize())
    q.copy(parentQ).invert().multiply(delta).multiply(parentQ)
    bone.quaternion.premultiply(q).normalize()
    bone.updateWorldMatrix(false,false)
  }
  function place(bone,target){
    save(bone)
    // target is already expressed in the neutral, unscaled avatar frame.
    world.copy(target).applyMatrix4(scope.matrixWorld)
    bone.position.copy(bone.parent.worldToLocal(world))
    bone.updateWorldMatrix(false,false)
  }
  function capture(chain,h,shift,weight,foot,table){
    const {a,b,c,p0,p1,p2,elbow,target,endOrientation}=chain
    readPoint(a,p0);readPoint(b,p1);readPoint(c,p2)
    readRotation(c,endOrientation)
    target.copy(p2)
    // For shoes, keep the same contact point at floor level; the affine
    // around the floor already scales the 70 mm ankle-to-sole separation.
    target.y+=weight*((foot?p2.y-shift/h:(p2.y-shift)/h)-p2.y)
    elbow.copy(p1)
    if(table)elbow.y+=(p1.y-shift)/h-p1.y
  }
  function retarget(chain,table){
    const {a,b,c,p0,p1,p2,target,elbow,endOrientation}=chain
    if(target.distanceToSquared(p2)<1e-10&&(!table||elbow.distanceToSquared(p1)<1e-10))return
    const l1=p0.distanceTo(p1),l2=p1.distanceTo(p2)
    v.copy(target).sub(p0);const distance=v.length()
    if(distance<1e-6||l1<1e-6||l2<1e-6)return
    // The chess forearm rests on the table. Preserve both anatomical targets
    // when the needed length correction stays below the fitted seam margin.
    const pinElbow=table&&Math.abs(elbow.distanceTo(p0)-l1)<.024&&Math.abs(elbow.distanceTo(target)-l2)<.024
    if(!pinElbow){
      v.multiplyScalar(1/distance)
      w.copy(p1).sub(p0).addScaledVector(v,-w.dot(v))
      if(w.lengthSq()<1e-10)w.set(0,0,1).addScaledVector(v,-v.z)
      if(w.lengthSq()<1e-10)w.set(1,0,0).addScaledVector(v,-v.x)
      w.normalize()
      const d=Math.min(l1+l2-.001,Math.max(Math.abs(l1-l2)+.001,distance))
      const q=(l1*l1+d*d-l2*l2)/(2*d)
      elbow.copy(p0).addScaledVector(v,q).addScaledVector(w,Math.sqrt(Math.max(0,l1*l1-q*q)))
    }
    aim(a,here.copy(p1).sub(p0),at.copy(elbow).sub(p0))
    b.updateWorldMatrix(false,false)
    if(pinElbow)place(b,elbow)
    c.updateWorldMatrix(false,false)
    const actualB=readPoint(b,here)
    const actualC=readPoint(c,f)
    aim(b,actualC.sub(actualB),at.copy(target).sub(actualB))
    c.updateWorldMatrix(false,false)
    readPoint(c,f)
    // Pad contact at the right wrist and floor contact at the ankle are more
    // important than the last few millimeters of a fully extended limb.
    // Typical constrained poses use no translation correction at all.
    const residual=f.distanceTo(target)
    if(residual>.0003&&residual<.024)place(c,target)
    save(c)
    readRotation(c.parent,parentQ)
    c.quaternion.copy(parentQ.invert().multiply(endOrientation)).normalize()
    c.updateWorldMatrix(false,false)
  }

  return {scope,restore,apply(heightCm,{station='room',moving=false}={}){
    // Calling apply twice (such as a frozen review sample) remains idempotent.
    restore()
    const h=normalizeHeightCm(heightCm)/AVATAR_BASE_HEIGHT_CM
    scope.scale.y=h
    if(h===1||!hips){
      scope.position.y=0
      return
    }
    const cut=seatStations.has(station)||moving
    const handWeight=!moving&&handStations.has(station)?1:0
    if(!cut&&!handWeight){scope.position.y=0;return}
    scope.updateWorldMatrix(true,true)
    inv.copy(scope.matrixWorld).invert()
    readPoint(hips,hip)
    // The pivot moves continuously from the room floor to the loaded pelvis
    // as the Blender clip descends, avoiding a height discontinuity on arrival.
    const seated=cut?1-smooth(.610,.835,hip.y):0
    const shift=(1-h)*hip.y*seated
    scope.position.y=shift
    scope.updateWorldMatrix(true,true)
    inv.copy(scope.matrixWorld).invert()
    const armWeight=handWeight||(moving?1-smooth(.605,.680,hip.y):0)
    const table=station==='game'&&armWeight>.999
    if(seated>.00001)for(const chain of legs)capture(chain,h,shift,1,true,false)
    if(armWeight>.00001)for(const chain of arms)capture(chain,h,shift,armWeight,false,table)
    if(seated>.00001)for(const chain of legs)retarget(chain,false)
    if(armWeight>.00001)for(const chain of arms)retarget(chain,table)
  }}
}
