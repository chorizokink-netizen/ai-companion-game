import {useLayoutEffect,useRef} from 'react'
import {LoopOnce,LoopRepeat} from 'three'
import {journeyPlan,seatOffset} from './lifeJourney.js'

const sitName=(station,male)=>'sit_'+station+(male&&station!=='tea'?'_man':'')+'_v12'
const neutralPivots=new WeakMap()
const ease=t=>t*t*t*(t*(t*6-15)+10)
const place=(group,p)=>{group.position.set(p.x,p.y,p.z);group.rotation.y=p.yaw}

// Sample the Blender cycle and move the root on the same clock. A short frame,
// dropped frame or tap during another trip cannot accumulate a foot-speed error.
export function useLifeJourney({group,actor,pack,male,journey,reducedMotion,active}){
  const trip=useRef(null)
  const completed=useRef(null)
  const stale=useRef([]), spare=useRef(null)
  const moving=useRef(null)
  function stopWalk(keep=false){
    if(moving.current&&!keep){moving.current.stop();moving.current=null}
    if(!keep){for(const a of stale.current)a.stop();stale.current=[];spare.current?.stop();spare.current=null}
  }
  useLayoutEffect(()=>()=>{
    stopWalk()
    trip.current=null
    completed.current=null
    if(journey)journey.camera.current=null
  },[actor])
  function finish(state){
    place(group.current,state.destination)
    // Keep the seat's matching final sample while the lazy activity mounts.
    actor.holdTravelPose=true
    completed.current=state.to
    trip.current=null
    journey.onArrival(state.to)
  }
  function frame(dt,gl){
    if(!journey||!group.current)return false
    const {settled,requested,anchors,camera,onTravel}=journey
    if(completed.current&&settled===completed.current)completed.current=null
    if(!trip.current&&!completed.current&&requested!==settled){
      if(!pack&&!journey.failed&&!reducedMotion.current)return false
      if(journey.failed||reducedMotion.current){
        place(group.current,anchors[requested]);onTravel(false);journey.onArrival(requested)
        return false
      }
      const destination=anchors[requested], origin=anchors[settled]
      trip.current={to:requested,destination,steps:journeyPlan(settled,requested,origin,destination),index:0,t:0,tag:null}
      actor.holdTravelPose=false
      onTravel(true)
    }
    const state=trip.current
    if(!state){
      if((import.meta.env.VITE_V17_REVIEW==='1'||import.meta.env.VITE_V16_REVIEW==='1'||import.meta.env.VITE_V15_REVIEW==='1'||import.meta.env.VITE_V14_REVIEW==='1'||import.meta.env.VITE_V13_REVIEW==='1'||import.meta.env.VITE_V12_REVIEW==='1')&&!completed.current)gl.domElement.dataset.journey='arrived'
      return !!completed.current
    }
    const step=state.steps[state.index]
    if(!step){finish(state);return true}
    let name='walk_v12', adjacent, mix=0
    if(step.kind==='turn'){
      const side=step.angle<0?'left':'right', degrees=Math.abs(step.angle)*180/Math.PI
      const bin=Math.max(15,Math.min(90,Math.floor(degrees/15+1e-6)*15))
      const pivot=n=>'pivot_'+side+(n===90?'':'_'+n)+'_v12'
      name=pivot(bin)
      if(degrees<14.99){
        const source=pack.animations.find(c=>c.name===name)
        if(source&&!neutralPivots.has(source))neutralPivots.set(source,source.clone())
        adjacent=neutralPivots.get(source)
        mix=1-degrees/15
      }else if(bin<90&&degrees>bin+.01){
        adjacent=pack.animations.find(c=>c.name===pivot(bin+15))
        mix=(degrees-bin)/15
      }
    }
    if(step.seat)name=sitName(step.seat,male)
    const clip=pack.animations.find(c=>c.name===name)
    if(!clip){finish(state);return true}
    const duration=step.duration??clip.duration
    const entering=state.tag!==step
    if(entering){
      spare.current?.stop()
      spare.current=null
      const previous=moving.current??active.current?.next
      const action=actor.mixer.clipAction(clip)
      const blends=previous&&previous!==action&&!step.seat&&!state.tag?.seat&&!adjacent
      if(previous&&previous!==action){
        if(blends){previous.fadeOut(.16);stale.current.push(previous)}
        else{previous.stop();for(const a of stale.current)a.stop();stale.current=[]}
      }
      moving.current=action
      stale.current=stale.current.filter(a=>a!==action)
      action.reset().setLoop(step.kind==='walk'?LoopRepeat:LoopOnce,step.kind==='walk'?Infinity:1)
      action.clampWhenFinished=true
      action.setEffectiveTimeScale(0).setEffectiveWeight(adjacent?1-mix:1).play()
      if(adjacent){
        const helper=actor.mixer.clipAction(adjacent)
        helper.reset().setLoop(LoopOnce,1).setEffectiveTimeScale(0).setEffectiveWeight(mix).play()
        spare.current=helper
      }
      if(blends)action.fadeIn(.16)
      state.tag=step
      state.fade=.18
    }
    state.t=Math.min(duration,state.t+dt)
    const s=state.t/duration
    const action=moving.current
    if(step.kind==='walk'){
      group.current.position.set(step.x+(step.nx-step.x)*s,state.destination.y,step.z+(step.nz-step.z)*s)
      group.current.rotation.y=step.yaw
      action.time=state.t%clip.duration
    }else if(step.kind==='turn'){
      group.current.position.set(step.x,state.destination.y,step.z)
      group.current.rotation.y=step.yaw+step.angle*ease(s)
      action.time=Math.min(clip.duration-.00001,s*clip.duration)
      if(spare.current)spare.current.time=mix&&Math.abs(step.angle)<Math.PI/12?0:action.time
    }else{
      place(group.current,step.point)
      action.time=Math.min(clip.duration-.00001,(step.kind==='rise'?1-s:s)*clip.duration)
    }
    if((state.fade-=dt)<0&&stale.current.length){
      for(const a of stale.current)a.stop()
      stale.current=[]
    }
    camera.current={x:group.current.position.x,z:group.current.position.z,kind:step.kind,to:state.to}
    if((import.meta.env.VITE_V17_REVIEW==='1'||import.meta.env.VITE_V16_REVIEW==='1'||import.meta.env.VITE_V15_REVIEW==='1'||import.meta.env.VITE_V14_REVIEW==='1'||import.meta.env.VITE_V13_REVIEW==='1'||import.meta.env.VITE_V12_REVIEW==='1')){
      const params=new URLSearchParams(location.search)
      const mark=Number(params.get('walkmark'))
      const walkIndex=state.steps.slice(0,state.index+1).filter(s=>s.kind==='walk').length
      if(params.has('walkmark')&&step.kind==='walk'&&mark===walkIndex&&s>=.48&&s<.94){
        state.t=Math.max(0,state.t-dt)
        gl.domElement.dataset.journeyStill='true'
      }
      Object.assign(gl.domElement.dataset,{journey:step.kind,journeyTo:state.to,journeyProgress:s.toFixed(3),
        walkX:group.current.position.x.toFixed(3),walkZ:group.current.position.z.toFixed(3),walkYaw:group.current.rotation.y.toFixed(3),
        walkClock:action.time.toFixed(3),walkLeg:String(walkIndex)})
    }
    if(state.t>=duration){state.t=0;state.index++}
    return true
  }
  function clear(){
    stopWalk()
    actor.holdTravelPose=false
    if(journey?.camera)journey.camera.current=null
  }
  return {frame,clear}
}
