import {attachFaceMorphLayer} from './emotionMorphAssets.js'

export const CUSTOM_FACE_MORPHS=Object.freeze({
  eyeShape:'CustomEyeShape',nose:'CustomNose',lips:'CustomLips',
  jaw:'CustomJaw',brows:'CustomBrows',age:'CustomAge'
})
const identities=Object.freeze(['Identity1','Identity2','Identity3','Identity4'])
const extra=Object.freeze({ageLines:'CustomAgeLines',fullness:'PhysiqueFaceFull',
  ...Object.fromEntries(identities.map((name,i)=>['identity'+(i+1),name]))})
const officialAxes={...CUSTOM_FACE_MORPHS,fullness:extra.fullness}
const negativeAxes=Object.fromEntries(Object.entries(officialAxes).map(([field,target])=>[field+'Neg',target+'Neg']))
const clamp=value=>Math.max(-1,Math.min(1,Number(value)||0))
export function attachCustomizationMorphs(actorScene,sharedScene,male=false){
  const layer=attachFaceMorphLayer(actorScene,sharedScene,male,'FaceCustomization',
    {...CUSTOM_FACE_MORPHS,...extra,...(male?negativeAxes:{})},male?0:-1)
  return {...layer,set(face){
    const value=Number(face?.identity)
    const identity=Number.isInteger(value)&&value>=0&&value<=4?value:0
    const age=Number(face?.age)||0
    const fullness=Number(face?.fullness)||0
    const rawNose=Math.max(-1,Math.min(1,Number(face?.nose)||0))
    // Ease the inverse rate near its narrow limit: the same Blender shape
    // stays visible, without folding the thin nostril rim back into itself.
    const nose=!male&&rawNose<0?rawNose*(1-.30*rawNose*rawNose):rawNose
    const values={...face,nose,age,ageLines:Math.max(0,age),fullness,
      identity1:Number(identity===1),identity2:Number(identity===2),
      identity3:Number(identity===3),identity4:Number(identity===4)}
    // The male MPFB2 carrier has a real independent target at each end.
    // Negating a positive target is not the stock negative modifier.
    if(male)for(const key of Object.keys(officialAxes)){
      const signed=clamp(values[key])
      values[key]=Math.max(0,signed)
      values[key+'Neg']=Math.max(0,-signed)
    }
    layer.set(values)
  }}
}
