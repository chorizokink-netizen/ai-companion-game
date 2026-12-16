import { Float32BufferAttribute } from 'three'
import { physiqueProfile } from './avatar-physique-profile.js'

export const physiques = Object.freeze(['lean','standard','full'])
const sat=x=>Math.min(1,Math.max(0,x))
const smooth=(a,b,x)=>{const t=sat((x-a)/(b-a));return t*t*(3-2*t)}
const mix=(a,b,t)=>a+(b-a)*t
const roundOffset=x=>x/Math.hypot(1,x/.091)

/** Shared fitted-space sculpt. Independent of animation and frame rate. */
export function physiquePoint(x,y,z,physique,gender,target=[0,0,0],outfit){
  const w=Object.hasOwn(physiqueProfile.strengths,physique)?physiqueProfile.strengths[physique]:0
  target[0]=x;target[1]=y;target[2]=z
  const u=Math.abs(x)
  if(!w||y<=.13||y>=1.47||u>=.69)return target
  const key=gender===true||gender==='male'||gender==='man'?'man':'woman'
  const rows=physiqueProfile.sections[key]
  let dx=0,dz=0,armGate=0
  if(y>1.077){
    const j=y<physiqueProfile.armAxis[1][0]?0:1,a=physiqueProfile.armAxis[j],b=physiqueProfile.armAxis[j+1]
    const t=sat((y-a[0])/(b[0]-a[0])),cx=mix(a[1],b[1],t),cz=mix(a[2],b[2],t)
    const span=smooth(1.077,1.151,y)*(1-smooth(1.419,1.47,y))
    armGate=span*smooth(cx-.151,cx-.049,u)*(1-smooth(cx+.082,cx+.230,u))
    armGate*=1-smooth(.096,.244,Math.abs(z-cz))
    const [bulk,shift]=physiqueProfile.arm[key],sign=x<0?-1:1
    const radial=bulk*(.62+.38*smooth(1.15,1.265,y)),shoulder=smooth(1.218,1.327,y)*(1-smooth(1.402,1.468,y))
    dx+=w*sign*(radial*roundOffset(u-cx)+shift*shoulder)*armGate
    dz+=w*radial*roundOffset(z-cz)*armGate
  }
  if(y>rows[0][0]&&u<.425){
    let i=0
    while(y>=rows[i+1][0])i++
    const a=rows[i],b=rows[i+1],t=smooth(a[0],b[0],y)
    const gate=(1-smooth(.201,.425,u))
    dx+=w*x*mix(a[1],b[1],t)*gate
    const center=mix(a[3],b[3],t),sagittal=.21+.79*smooth(center-.055,center+.021,z)
    dz+=w*(z-center)*mix(a[2],b[2],t)*gate*sagittal
  }
  if(y<.93){
    const [ankle,thigh,wide,deep]=physiqueProfile.leg[key],t=smooth(.15,.83,y)
    const centerX=mix(ankle,thigh,t)*(x<0?-1:1),centerZ=.032+.034*t
    const gate=smooth(.010,.060,u)*(1-smooth(.240,.36,u))
    const leg=smooth(.13,.25,y)*(1-smooth(.78,.93,y))
    const gain=.58+.42*smooth(.43,.69,y)
    dx+=w*(x-centerX)*wide*leg*gate*gain
    dz+=w*(z-centerZ)*deep*leg*gate*gain
  }
  if(key==='man'&&physique==='lean'&&outfit==='Outfit_M_sport'){
    // Keep the existing fitted jersey underarm just outside the lean sleeve
    // opening. Local ease only; retain the shoulder seams and hand bind pose.
    const ease=smooth(.267,.306,u)*(1-smooth(.374,.430,u))
      *smooth(1.238,1.278,y)*(1-smooth(1.312,1.356,y))
      *(1-smooth(.050,.094,Math.abs(z)))
    dx+=(x<0?-1:1)*.0052*ease
  }
  target[0]+=dx;target[2]+=dz
  return target
}

/** Copy one fitted skin / wardrobe mesh. Keeps the source, attributes,
 * index groups, skin weights and named facial target accessors intact. */
export function applyPhysiqueGeometry(source,physique,gender,outfit){
  if(physique!=='lean'&&physique!=='full')return source
  const g=source.clone()
  const p=source.attributes.position,n=source.attributes.normal,t=source.attributes.tangent
  const ps=new Float32Array(p.count*3)
  const ns=n?new Float32Array(n.count*3):null,ts=t?new Float32Array(t.count*4):null
  const p0=[0,0,0],px=[0,0,0],py=[0,0,0],pz=[0,0,0]
  const e=.0001,d=1/e
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i),j=i*3,k=i*4
    physiquePoint(x,y,z,physique,gender,p0,outfit)
    ps[j]=p0[0];ps[j+1]=y;ps[j+2]=p0[2]
    let a=1,b=0,c=0,f=0,h=0,l=1
    // Jacobian of the rest-space field. Inverse transpose keeps normals
    // watertight even on Blender UV splits; tangents use the forward map.
    if((n||t)&&y>.13&&y<1.47&&Math.abs(x)<.69){
      physiquePoint(x+e,y,z,physique,gender,px,outfit)
      physiquePoint(x,y+e,z,physique,gender,py,outfit)
      physiquePoint(x,y,z+e,physique,gender,pz,outfit)
      a=(px[0]-p0[0])*d;b=(py[0]-p0[0])*d;c=(pz[0]-p0[0])*d
      f=(px[2]-p0[2])*d;h=(py[2]-p0[2])*d;l=(pz[2]-p0[2])*d
    }
    if(n){
      const vx=n.getX(i),vy=n.getY(i),vz=n.getZ(i),det=a*l-c*f
      const nx=(l*vx-f*vz)/det,nz=(a*vz-c*vx)/det,ny=vy-b*nx-h*nz
      const s=1/(Math.hypot(nx,ny,nz)||1)
      ns[j]=nx*s;ns[j+1]=ny*s;ns[j+2]=nz*s
    }
    if(t){
      const vx=t.getX(i),vy=t.getY(i),vz=t.getZ(i)
      const tx=a*vx+b*vy+c*vz,tz=f*vx+h*vy+l*vz,s=1/(Math.hypot(tx,vy,tz)||1)
      ts[k]=tx*s;ts[k+1]=vy*s;ts[k+2]=tz*s;ts[k+3]=t.getW(i)
    }
  }
  g.setAttribute('position',new Float32BufferAttribute(ps,3))
  if(ns)g.setAttribute('normal',new Float32BufferAttribute(ns,3))
  if(ts)g.setAttribute('tangent',new Float32BufferAttribute(ts,4))
  g.computeBoundingBox();g.computeBoundingSphere()
  return g
}


// Retuck only the fuller male cinema throw. Pelvis, backrest, bowl, and
// skeletal anchors remain identical to the validated v13 seating.
export function fitPhysiqueProp(node,physique,male){
  if(node?.name==='MovieBlanket'&&physique==='full'&&male){
    node.scale.x=1.07
    node.position.y=.026
    node.rotation.x=.040
  }
  return node
}
