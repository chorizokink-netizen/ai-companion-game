const TAU=Math.PI*2
export const WALK_SPEED=.88
export const seatOffset={movie:.520,game:.30,tea:.37}
const common=[.24,-.04]
// Center-line paths surveyed against the Blender room geometry. Turn points
// are outside the chair arms, sofa/coffee-table gap and kitchen peninsula.
const passes={
  room:[[.22,1.66]], paint:[[.22,1.66],[.73,1.62]],
  movie:[[-1.72,.84],[-1.72,-.06]],
  game:[[-1.37,-1.36],[-1.08,-1.36],[-1.08,-.09]],
  cook:[[1.02,-1.94],[1.02,-.10]],
  tea:[[2.55,-1.88],[1.02,-1.88],[1.02,-.10]],
}
export const turnDelta=(from,to)=>((to-from+Math.PI+TAU)%TAU)-Math.PI
export const smoothStep=x=>x*x*(3-2*x)
export function standingPose(anchor,station){
  const offset=seatOffset[station]??0
  return {...anchor,x:anchor.x+Math.sin(anchor.yaw)*offset,z:anchor.z+Math.cos(anchor.yaw)*offset}
}
export function journeyPlan(from,to,origin,destination){
  if(from===to)return []
  const start=standingPose(origin,from),end=standingPose(destination,to)
  const route=[[start.x,start.z],...(passes[from]??[]),common,...(passes[to]??[]).slice().reverse(),[end.x,end.z]]
  // Skip redundant branches/equal offsets, not just identical points.
  if(['cook','tea'].includes(from)&&['cook','tea'].includes(to)){
    route.splice(1,route.length-2,[start.x,-1.91],[end.x,-1.91])
  }
  let yaw=start.yaw
  const actions=[]
  if(seatOffset[from])actions.push({kind:'rise',seat:from,point:origin})
  const turn=(x,z,wanted)=>{
    const angle=turnDelta(yaw,wanted)
    if(Math.abs(angle)>.035){
      const parts=Math.ceil(Math.abs(angle)/(Math.PI/2+.00001)), part=angle/parts
      for(let i=0;i<parts;i++)actions.push({kind:'turn',x,z,yaw:yaw+i*part,angle:part,
        duration:.39+.375*Math.sqrt(Math.abs(part)/(Math.PI/2))})
    }
    yaw=wanted
  }
  let [x,z]=route[0]
  for(const [nx,nz] of route.slice(1)){
    const distance=Math.hypot(nx-x,nz-z)
    if(distance<.065)continue
    turn(x,z,Math.atan2(nx-x,nz-z))
    actions.push({kind:'walk',x,z,nx,nz,yaw,distance,duration:distance/WALK_SPEED})
    x=nx;z=nz
  }
  turn(end.x,end.z,end.yaw)
  if(seatOffset[to])actions.push({kind:'sit',seat:to,point:destination})
  return actions
}
