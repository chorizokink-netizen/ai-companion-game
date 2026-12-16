export const facialFields=['eyeShape','nose','lips','jaw','brows','age']
export const physiques=['lean','standard','full']
export const heightLimits={min:166,max:184,default:175}
const priorPalettes=[
  ['#f2cdb8','#edbe9f','#d69e78','#bd8366','#9a614a','#663c32'],
  ['#e8c9bc','#dcb1a3','#c7947d','#ae7f6d','#906456','#5d3d39'],
]
export const skinTones=['#f1cbb8','#e6bda8','#d7a58d','#c38e76','#9e6d55','#6c4638']
export const skinTone=value=>{
  if(skinTones.includes(value))return value
  for(const palette of priorPalettes){
    const previous=palette.indexOf(value)
    if(previous>=0)return skinTones[previous]
  }
  return skinTones[3]
}
export const presetLabels=['Збалансовані риси','М’які риси','Кутові риси','Вузьке обличчя','Зрілі риси']
const identity=(index,age)=>Object.freeze({identity:index,eyeShape:0,nose:0,lips:0,jaw:0,brows:0,age})
const common=[identity(0,0),identity(1,-1),identity(2,-.3),identity(3,.4),identity(4,1)]
const man=[common[0],common[1],identity(2,-.4),common[3],common[4]]
export const facePresets=gender=>gender==='male'?man:common
const number=(value,fallback)=>typeof value==='number'&&Number.isFinite(value)?value:fallback
const range=(value,min,max)=>Math.min(max,Math.max(min,value))
export function normalizeFace(value){
  return {...Object.fromEntries(facialFields.map(key=>[key,range(number(value?.[key],0),-1,1)])),identity:range(Math.round(number(value?.identity,0)),0,4)}
}
export function normalizeAppearance(value={}){
  return {face:normalizeFace(value.face),
    physique:physiques.includes(value.physique)?value.physique:'standard',
    height:Math.round(range(number(value.height,heightLimits.default),heightLimits.min,heightLimits.max)),
    skin:skinTone(value.skin),beard:value.beard==='shaved'?'shaved':'stubble'}
}
export const usesFaceMorphs=face=>number(face?.identity,0)!==0||facialFields.some(key=>Math.abs(number(face?.[key],0))>1e-4)
export const physiqueFullness=id=>id==='full'?.83:id==='lean'?-.40:0
export const usesAppearanceCarrier=avatar=>usesFaceMorphs(avatar?.face)||physiqueFullness(avatar?.physique)!==0
export function matchingFacePreset(gender,value){
  return facePresets(gender).findIndex(preset=>preset.identity===number(value?.identity,0)&&facialFields.every(key=>Math.abs(preset[key]-number(value?.[key],0))<.005))
}
export const apparentAge=face=>Math.round(35+10*range(number(face?.age,0),-1,1))
export const heightScale=height=>range(number(height,heightLimits.default),heightLimits.min,heightLimits.max)/heightLimits.default
