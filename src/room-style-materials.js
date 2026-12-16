/** The palette touches original PBR slots, never geometry, movement anchors,
 * UV1 / baked irradiance or the mobile room's custom lighting shader. */
const named=(o,name)=>o===name||o?.startsWith(name+'_')||o?.startsWith(name+'.')
const inside=(node,name)=>{
  for(let o=node;o;o=o.parent)if(named(o.name,name))return true
  return false
}

export const roomBackdrops=Object.freeze({
  scandinavian:{wall:'#ded5c2',trim:'#cbb89c',frame:'#b29371',canvas:'#e4d7bd',art:'#8c9a87'},
  modern:{wall:'#454853',trim:'#333943',frame:'#5b5857',canvas:'#7d808b',art:'#3e6671'},
  plants:{wall:'#a0ac80',trim:'#a4825d',frame:'#936b4d',canvas:'#dcc794',art:'#728653'},
})

export function mapRoomStyleRole(mesh,material){
  const n=material?.name??''
  if(n==='Travertine limewash')return 'Style_Wall'
  if(n==='Oak · honey board')return 'Style_Floor1'
  if(n==='Oak · alder board')return 'Style_Floor2'
  if(n==='Oak · toasted board')return 'Style_Floor3'
  if(n==='Oak • open grain')return inside(mesh,'Architecture')?'Style_Floor0':'Style_Wood'
  if(n==='Pale ash • open grain')return inside(mesh,'Architecture')||inside(mesh,'Window')?'Style_Trim':'Style_Wood'
  if(n==='Warm painted timber')return 'Style_Trim'
  if(n==='Woven rust upholstery')return 'Style_Sofa'
  if(n==='Oat bouclé')return inside(mesh,'Window')?'Style_Curtain':inside(mesh,'Sofa')?'Style_Accent':'Style_Rug'
  if(n==='Natural cotton runner')return 'Style_Rug'
  if(n==='Indigo cotton'||n==='Madras lines')return 'Style_Accent'
  if(n==='Cobalt slate cabinetry'||n==='Deep blue accent'&&inside(mesh,'KitchenCabinetry'))return 'Style_Cabinet'
  if(n==='Honed ivory quartz')return 'Style_Quartz'
  if(n.startsWith('Zellige sand'))return 'Style_Tile'
  if(n==='Olive leaf shade'||n==='Olive silk'||n==='Leaf warm green'){
    return inside(mesh,'WindowPlant')||inside(mesh,'SofaPlant')||inside(mesh,'KitchenHerbs')?'Style_Leaf':null
  }
  if(n==='Iron oxide earthenware')return 'Style_Pot'
  if(n==='Satin bronze')return 'Style_Metal'
  if(n==='Original sofa rust, matched upholstery')return 'Style_Cinema'
  if(n==='Rust welt piping')return 'Style_CinemaWelt'
  if(n==='Tea chair • woven olive')return 'Style_TeaChair'
  if(n==='Tea chair • self welt')return 'Style_CinemaWelt'
  if(n==='Tea chair • warm ash')return 'Style_Wood'
  return null
}

export function applyRoomStyle(target,swatch){
  if(!swatch)return target
  if(target.color&&swatch.color)target.color.copy(swatch.color)
  for(const field of ['map','normalMap','roughnessMap','metalnessMap','roughness','metalness',
                      'specularIntensity','sheen','sheenRoughness']){
    if(field in target&&field in swatch)target[field]=swatch[field]
  }
  if(target.normalScale&&swatch.normalScale)target.normalScale.copy(swatch.normalScale)
  if(target.specularColor&&swatch.specularColor)target.specularColor.copy(swatch.specularColor)
  if(target.sheenColor&&swatch.sheenColor)target.sheenColor.copy(swatch.sheenColor)
  target.needsUpdate=true
  return target
}
