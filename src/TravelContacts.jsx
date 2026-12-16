import {useRef} from 'react'
import {useFrame} from '@react-three/fiber'
import {MathUtils,Vector3} from 'three'

const vertex='varying vec2 p;void main(){p=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}'
const fragment='varying vec2 p;uniform float opacity;void main(){float a=1.-smoothstep(.10,.99,dot(p,p));gl_FragColor=vec4(.085,.061,.042,opacity*a*a);}'
const shoe=new Vector3(),toe=new Vector3()
function FootContact({actor,side}){
  const node=useRef(null)
  useFrame(()=>{
    const mesh=node.current, foot=actor.bones.get(side+'_Foot'), tip=actor.bones.get(side+'_Toe')
    if(!mesh||!foot||!tip)return
    foot.getWorldPosition(shoe);tip.getWorldPosition(toe)
    mesh.rotation.y=Math.atan2(toe.x-shoe.x,toe.z-shoe.z)
    mesh.position.copy(shoe).lerp(toe,.42)
    const {x,z}=mesh.position
    const rug=x>=-2.29&&x<=.28&&z>=-.66&&z<=2.38
    mesh.position.y=rug?.035:.014
    mesh.children[0].material.uniforms.opacity.value=.49*(1-MathUtils.smoothstep(shoe.y,.087,.23))
  })
  return <group ref={node}><mesh rotation-x={-Math.PI/2}>
    <planeGeometry args={[.225,.34]}/>
    <shaderMaterial transparent depthWrite={false} toneMapped={false}
      uniforms={{opacity:{value:0}}} vertexShader={vertex} fragmentShader={fragment}/>
  </mesh></group>
}
export default function TravelContacts({actor}){
  return <><FootContact actor={actor} side="L"/><FootContact actor={actor} side="R"/></>
}
