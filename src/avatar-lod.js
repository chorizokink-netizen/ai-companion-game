import {BufferAttribute, Uint32BufferAttribute} from 'three'
import {MeshoptSimplifier} from 'meshoptimizer/simplifier'

export const avatarLodReady=MeshoptSimplifier.ready

// Keep UV seams, hands and the entire head. Weight normals, UVs and the
// skin weights so simplification does not fold visible clothing or joints.
export function makeAvatarLod(geometry){
  const pos=geometry.getAttribute('position'), index=geometry.index
  const normal=geometry.getAttribute('normal'), uv=geometry.getAttribute('uv')
  const weights=geometry.getAttribute('skinWeight')
  if(!MeshoptSimplifier.supported||!index||index.count<6000||!normal||!uv||!weights||geometry.groups.length>1)return null
  const positions=new Float32Array(pos.count*3)
  const attributes=new Float32Array(pos.count*9)
  const lock=new Uint8Array(pos.count)
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i)
    positions.set([x,y,z],i*3)
    attributes.set([normal.getX(i),normal.getY(i),normal.getZ(i),uv.getX(i),uv.getY(i),
      weights.getX(i),weights.getY(i),weights.getZ(i),weights.getW(i)],i*9)
    if(y>1.46||(Math.abs(x)>.46&&y>.86&&y<1.24))lock[i]=1
  }
  const exact=Uint32Array.from(index.array)
  const [reduced]=MeshoptSimplifier.simplifyWithAttributes(exact,positions,3,attributes,9,
    [.35,.35,.35,.25,.25,.25,.25,.25,.25],lock,Math.floor(index.count*.42/3)*3,.009,['LockBorder'])
  if(reduced.length>=index.count*.9||!reduced.length)return null
  const compact=new geometry.constructor()
  for(const [name,attribute] of Object.entries(geometry.attributes))compact.setAttribute(name,attribute)
  compact.morphAttributes=geometry.morphAttributes
  compact.morphTargetsRelative=geometry.morphTargetsRelative
  compact.setIndex(pos.count<65536?new BufferAttribute(Uint16Array.from(reduced),1):new Uint32BufferAttribute(reduced,1))
  return compact
}
