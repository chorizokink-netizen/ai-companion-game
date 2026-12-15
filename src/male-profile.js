import { Float32BufferAttribute, Matrix3, Vector3 } from 'three'

const step=(lo,hi,x)=>{const a=Math.min(1,Math.max(0,(x-lo)/(hi-lo)));return a*a*(3-2*a)}
const band=(x,a,b,c,d)=>step(a,b,x)*(1-step(c,d,x))

/* Anatomical proportions in the existing rig's rest space (metres). The face
   field is zero above the lower cheek: eyelids, brow ridge, ears and scalp
   retain the coordinate system of the original eyes and hair. */
export function maleRestPoint(x,y,z,head,target){
  const u=Math.abs(x)
  const collar=band(u,0,.026,.067,.111)
  const shoulder=band(y,1.14,1.36,1.43,1.51)*(1-step(.22,.39,u))
  const neck=band(y,1.404,1.450,1.487,1.516)*collar
  let dx=x*(.13*shoulder+.18*neck)
  let dy=0, dz=0
  if(head){
    const jaw=band(y,1.495,1.521,1.544,1.590)*band(u,.005,.034,.063,.078)*step(.020,.070,z)
    const ramus=band(y,1.501,1.530,1.548,1.592)*band(u,.025,.048,.061,.077)*band(z,.012,.043,.081,.108)
    const chin=band(y,1.494,1.516,1.527,1.550)*(1-step(.023,.042,u))*step(.079,.117,z)
    const cheek=band(y,1.546,1.556,1.570,1.586)*band(u,.032,.057,.068,.081)*band(z,.053,.088,.117,.141)
    dx+=Math.sign(x)*(.0078*jaw+.0026*ramus+.0029*chin*step(.000,.019,u)-.0012*cheek)
    dy-=.0029*chin+.00155*jaw*(1-step(1.532,1.558,y))
    dz+=.0041*chin+.0018*ramus-.0013*cheek
    // A slim, front-only laryngeal prominence and two broad neck tendons.
    const throat=band(y,1.432,1.452,1.473,1.491)*step(.041,.067,z)
    const center=1-step(.005,.021,u)
    const tendon=1-step(.006,.015,Math.abs(u-(.024+.20*(y-1.463))))
    dz+=throat*(.0063*center+.0015*tendon)
  }
  return target.set(x+dx,y+dy,z+dz)
}

export function adultGeometry(source,head){
  const g=source.clone(),p=source.attributes.position,n=source.attributes.normal
  const values=new Float32Array(p.array)
  const normals=new Float32Array(n.array)
  const morphPositions=source.morphAttributes.position??[]
  const morphs=morphPositions.map(m=>new Float32Array(m.array))
  const morphNormals=source.morphAttributes.normal??[]
  const deltaNormals=morphNormals.map(m=>new Float32Array(m.array))
  const warp=(x,y,z,t)=>maleRestPoint(x,y,z,head,t)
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

export function fullerMaleBrows(mesh){
  const g=mesh.geometry.clone(),p=g.attributes.position
  // Keep the superior edge on the existing ridge; give the mid-body a fuller
  // profile while the tips remain narrow. Lift off the skin by 0.5 mm to keep
  // the existing alpha feather from intersecting the brow ridge.
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i), taper=band(Math.abs(x),.008,.021,.043,.061)
    p.setXYZ(i,x,y+taper*((y-1.645)*.58-.0005),z+.0005+.0004*taper)
  }
  p.needsUpdate=true
  g.computeBoundingBox();g.computeBoundingSphere()
  const m=mesh.material.clone()
  m.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      #ifdef USE_MAP
        vec4 brow=texture2D(map,vMapUv);
        brow.a=pow(brow.a,0.74);
        diffuseColor*=brow;
      #endif
    `)
  }
  m.customProgramCacheKey=()=> 'male-brow-density-v5'
  mesh.geometry=g;mesh.material=m
  return {geometry:g,material:m}
}

export const stubbleFunctions=`
float stubbleGrain(vec2 uv) {
  vec2 q=uv*690.0;
  vec2 cell=floor(q);
  vec2 f=fract(q)-0.5;
  float seed=skinHash(vec3(cell,4.27));
  f-=vec2(seed-0.5,skinHash(vec3(cell,9.78))-0.5)*0.43;
  vec2 hair=vec2(f.x+0.36*f.y,f.y);
  float aa=clamp(length(fwidth(q))*0.37,0.035,0.23);
  float shape=1.0-smoothstep(0.13-aa*0.49,0.15+aa,length(hair*vec2(1.45,0.88)));
  return shape * smoothstep(0.16,0.54,seed)
               * (1.0-smoothstep(0.56,1.33,length(fwidth(q))));
}
`

export const stubbleColor=`
  float side=abs(p.x);
  float lower=1.496+0.018*smoothstep(0.023,0.079,side);
  float upper=1.536+0.042*smoothstep(0.022,0.080,side);
  float focus=smoothstep(lower,lower+0.016,p.y)*(1.0-smoothstep(upper,upper+0.019,p.y));
  float beard=focus*smoothstep(0.027,0.097,p.z);
  float philtrum=(1.0-smoothstep(0.025,0.038,side))*smoothstep(0.132,0.148,p.z)
    * smoothstep(1.557,1.563,p.y)*(1.0-smoothstep(1.571,1.580,p.y));
  float shade=clamp(beard*0.82+philtrum*0.44,0.0,1.0);
  float grain=stubbleGrain(vec2(p.x+sign(p.x)*0.47*(0.146-p.z),p.y+0.19*p.z));
  float tint=shade*(0.46+0.50*grain);
  diffuseColor.rgb*=mix(vec3(1.0),vec3(0.55,0.59,0.63),tint);
`
