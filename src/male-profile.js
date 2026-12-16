import { Float32BufferAttribute, Matrix3, Vector3 } from 'three'

const step=(lo,hi,x)=>{const a=Math.min(1,Math.max(0,(x-lo)/(hi-lo)));return a*a*(3-2*a)}
const band=(x,a,b,c,d)=>step(a,b,x)*(1-step(c,d,x))

// Keep the existing outfit collar aligned with the baked male fitted skin.
function maleRestPoint(x,y,z,target){
  const u=Math.abs(x)
  const collar=band(u,0,.026,.067,.111)
  const shoulder=band(y,1.14,1.36,1.43,1.51)*(1-step(.22,.39,u))
  const neck=band(y,1.404,1.450,1.487,1.516)*collar
  return target.set(x+x*(.13*shoulder+.18*neck),y,z)
}

export function adultGeometry(source){
  const g=source.clone(),p=source.attributes.position,n=source.attributes.normal
  const values=new Float32Array(p.array)
  const normals=new Float32Array(n.array)
  const morphPositions=source.morphAttributes.position??[]
  const morphs=morphPositions.map(m=>new Float32Array(m.array))
  const morphNormals=source.morphAttributes.normal??[]
  const deltaNormals=morphNormals.map(m=>new Float32Array(m.array))
  const warp=(x,y,z,t)=>maleRestPoint(x,y,z,t)
  const pt=new Vector3(),tx=new Vector3(),ty=new Vector3(),tz=new Vector3(),sn=new Vector3(),nn=new Vector3(),v=new Vector3()
  const jac=new Matrix3(), eps=.0001
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
    warp(x,y,z,pt)
    if((pt.x-x)**2+(pt.y-y)**2+(pt.z-z)**2<1e-14)continue
    pt.toArray(values,3*i)
    warp(x+eps,y,z,tx).sub(pt).multiplyScalar(1/eps)
    warp(x,y+eps,z,ty).sub(pt).multiplyScalar(1/eps)
    warp(x,y,z+eps,tz).sub(pt).multiplyScalar(1/eps)
    jac.set(tx.x,ty.x,tz.x,tx.y,ty.y,tz.y,tx.z,ty.z,tz.z).invert().transpose()
    sn.fromBufferAttribute(n,i)
    nn.copy(sn).applyMatrix3(jac).normalize().toArray(normals,3*i)
    for(let k=0;k<morphs.length;k++){
      const delta=morphPositions[k]
      v.fromBufferAttribute(delta,i)
      if(g.morphTargetsRelative)v.set(v.x+x,v.y+y,v.z+z)
      warp(v.x,v.y,v.z,tx)
      if(g.morphTargetsRelative)tx.sub(pt)
      tx.toArray(morphs[k],3*i)
    }
    for(let k=0;k<deltaNormals.length;k++){
      v.fromBufferAttribute(morphNormals[k],i)
      if(g.morphTargetsRelative)v.add(sn)
      v.applyMatrix3(jac).normalize()
      if(g.morphTargetsRelative)v.sub(nn)
      v.toArray(deltaNormals[k],3*i)
    }
  }
  g.setAttribute('position',new Float32BufferAttribute(values,3))
  g.setAttribute('normal',new Float32BufferAttribute(normals,3))
  if(morphs.length)g.morphAttributes.position=morphs.map((a,i)=>{const attr=new Float32BufferAttribute(a,3);attr.name=morphPositions[i].name;return attr})
  if(deltaNormals.length)g.morphAttributes.normal=deltaNormals.map((a,i)=>{const attr=new Float32BufferAttribute(a,3);attr.name=morphNormals[i].name;return attr})
  g.computeBoundingBox();g.computeBoundingSphere()
  return g
}
