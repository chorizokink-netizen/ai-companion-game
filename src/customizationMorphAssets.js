import {attachFaceMorphLayer} from './emotionMorphAssets.js'

export const CUSTOM_FACE_MORPHS=Object.freeze({
  eyeShape:'CustomEyeShape',nose:'CustomNose',lips:'CustomLips',
  jaw:'CustomJaw',brows:'CustomBrows',age:'CustomAge'
})
export function attachCustomizationMorphs(actorScene,sharedScene,male=false){
  return attachFaceMorphLayer(actorScene,sharedScene,male,'FaceCustomization',CUSTOM_FACE_MORPHS,-1)
}
