import {useFrame} from '@react-three/fiber'
import {useRef} from 'react'
import {budgetStep, callPixelTiers, pixelTiers} from './frameBudget.js'

export {callPixelTiers, pixelTiers}
export function MobileFrameBudget({enabled,ready,onTier,startingTier=0,call=false}) {
  const tiers=call?callPixelTiers:pixelTiers
  const ref=useRef({elapsed:0,frames:0,slow:0,quick:0,tier:Math.min(tiers.length-1,Math.max(0,startingTier))})
  useFrame((_,dt)=>{
    const s=ref.current
    if(!enabled||!ready||document.visibilityState==='hidden'||dt<=0||dt>1){
      s.elapsed=0;s.frames=0;s.slow=0;s.quick=0
      return
    }
    s.elapsed+=dt;s.frames++
    if(s.elapsed<(call?.45:.65))return
    const fps=s.frames/s.elapsed
    s.elapsed=0;s.frames=0
    const next=budgetStep(s,fps,call)
    if(next!==null)onTier(next)
  })
  return null
}
