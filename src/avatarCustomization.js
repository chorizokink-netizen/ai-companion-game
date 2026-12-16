export const facialFields=['eyeShape','nose','lips','jaw','brows','age']
export const physiques=['lean','standard','full']
export const heightLimits={min:166,max:184,default:175}
export const skinTones=['#f2cdb8','#edbe9f','#d69e78','#bd8366','#9a614a','#663c32']
export const presetLabels=['Збалансовані риси','М’які риси','Виразні риси','Тонкі риси','Зрілі риси']
const face=(...values)=>Object.freeze(Object.fromEntries(facialFields.map((key,i)=>[key,values[i]])))
const neutral=face(0,0,0,0,0,0)
const woman=[
  neutral,face(.62,-.69,.75,-.64,-.42,-1),
  face(-.31,.48,.34,.72,.68,-.3),
  face(.34,-.24,-.63,-.42,.51,.4),
  face(-.55,.29,-.20,.42,-.31,1),
]
const man=[
  neutral,face(.48,-.41,.63,-.60,-.43,-1),
  face(-.40,.63,-.45,.82,.63,-.4),
  face(.49,-.53,.20,-.61,.54,.4),
  face(-.64,.52,-.30,.42,-.45,1),
]
export const facePresets=gender=>gender==='male'?man:woman
const number=(value,fallback)=>typeof value==='number'&&Number.isFinite(value)?value:fallback
const range=(value,min,max)=>Math.min(max,Math.max(min,value))
export function normalizeFace(value){
  return Object.fromEntries(facialFields.map(key=>[key,range(number(value?.[key],0),-1,1)]))
}
export function normalizeAppearance(value={}){
  return {face:normalizeFace(value.face),
    physique:physiques.includes(value.physique)?value.physique:'standard',
    height:Math.round(range(number(value.height,heightLimits.default),heightLimits.min,heightLimits.max)),
    skin:skinTones.includes(value.skin)?value.skin:'#bd8366'}
}
export const usesFaceMorphs=face=>facialFields.some(key=>Math.abs(number(face?.[key],0))>1e-4)
export function matchingFacePreset(gender,value){
  return facePresets(gender).findIndex(preset=>facialFields.every(key=>Math.abs(preset[key]-number(value?.[key],0))<.005))
}
export const apparentAge=face=>Math.round(35+10*range(number(face?.age,0),-1,1))
export const heightScale=height=>range(number(height,heightLimits.default),heightLimits.min,heightLimits.max)/heightLimits.default
