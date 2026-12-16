export const roomStyles=[
  {id:'scandinavian',name:'Тепла скандинавська',detail:'Світле дерево й льон',swatches:['#e8dccb','#ba8f61','#d8b49a']},
  {id:'modern',name:'Сучасна темна',detail:'Графіт і горіх',swatches:['#45454c','#41372f','#777587']},
  {id:'plants',name:'Затишна з рослинами',detail:'Шавлія й теракота',swatches:['#82927b','#9e714f','#b88269']},
]
export const decorChoices=[
  {id:'plant',name:'Рослина'},
  {id:'lamp',name:'Торшер'},
  {id:'bookshelf',name:'Книжкова полиця'},
  {id:'art',name:'Картина'},
  {id:'cat-bed',name:'Котяча лежанка'},
]
export function normalizeRoomDesign(value){
  const style=roomStyles.some(({id})=>id===value?.style)?value.style:null
  const requested=Array.isArray(value?.decor)?value.decor:[]
  const decor=decorChoices.flatMap(({id})=>requested.includes(id)?[id]:[])
  return {style,decor}
}
export function toggleRoomDecor(value,id){
  const {style,decor}=normalizeRoomDesign(value)
  if(!decorChoices.some(choice=>choice.id===id))return {style,decor}
  return normalizeRoomDesign({style,decor:decor.includes(id)?decor.filter(key=>key!==id):[...decor,id]})
}

const palette=(hemi,ground,key,fill,ambient,direct,secondary,bake)=>({hemi,ground,key,fill,ambient,direct,secondary,bake})
export const roomLighting=Object.freeze({
  scandinavian:palette('#f8f4ec','#8c8275','#fff5e8','#e5ebf5',1.64,1.72,.80,1.27),
  modern:palette('#dce5f6','#555364','#e4ecff','#dfc8b3',1.24,1.60,.70,.99),
  plants:palette('#ecf3e7','#7f816b','#fff1dc','#d7ecdc',1.54,1.62,.76,1.18),
})
