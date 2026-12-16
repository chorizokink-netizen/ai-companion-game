// The Canvas and governor use the same initial index and DPR table. A slow
// sample can never raise the render scale, even on a short SE viewport.
export const pixelTiers=[1.25,1.12,1,.90,.80,.72,.68,.64,.60]
export const callPixelTiers=[1,.90,.80,.72,.68,.64,.60,.54,.50]
export function budgetStep(s,fps,call=false){
  const tiers=call?callPixelTiers:pixelTiers
  const lastResort=call?tiers[s.tier]<=.68:s.tier===tiers.length-2
  s.slow=fps<(lastResort?30:call?38:34)?s.slow+1:0
  s.quick=fps>49?s.quick+1:0
  const grace=call?(fps<32?1:2):(lastResort?3:fps<24?1:2)
  if(s.slow>=grace&&s.tier<tiers.length-1){
    s.tier=Math.min(tiers.length-1,s.tier+(call&&fps<30&&!lastResort?2:1))
  }else if(s.quick>=(call?22:15)&&s.tier>0){
    s.tier--
  }else return null
  s.slow=0;s.quick=0
  return tiers[s.tier]
}
