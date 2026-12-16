export const catCoats=[
  {id:'ginger',name:'Рудий',swatches:['#bc5928','#e5a165','#f2dcb6']},
  {id:'gray',name:'Сірий таббі',swatches:['#8e8d80','#4d4d47','#d6d1bc']},
  {id:'black-white',name:'Чорно-білий',swatches:['#28272a','#eee6d4','#28272a']},
]
export const petActions=[
  {id:'sleep',name:'Спить на лежанці',clip:'cat_sleep'},
  {id:'walk',name:'Гуляє кімнатою',clip:'cat_walk_in_place'},
  {id:'sofa',name:'Сідає на дивані',clip:'cat_sofa_sit'},
  {id:'purr',name:'Муркоче',clip:'cat_purr'},
  {id:'rub',name:'Треться об ногу',clip:'cat_rub'},
  {id:'play',name:'Грається з м’ячиком',clip:'cat_play'},
  {id:'pet',name:'Погладити кота',clip:'cat_petting'},
]
export const normalizePet=value=>catCoats.find(c=>c.id===value)?.id??null
export const isSofaPet=mode=>['sofa','purr','pet'].includes(mode)
export const petPose={
  sleep:{position:[-1.75,.112,1.93],yaw:Math.PI/2},
  sofa:{position:[-2.49,.441,.450],yaw:Math.PI/2},
  rub:{position:[.085,.008,1.90],yaw:0},
  play:{position:[.35,.008,1.61],yaw:0},
}
export const catWalkSpeed=.44
// Fixed staging exclusively for the two review cameras, never for gameplay.
export const catReviewPose=[.58,.008,1.58]
// A continuous tangent path on the free strip of living-room floor, away
// from the seated area, wardrobe, coffee table and standing companion.
const centerX=.65,r=.31, near=1.42,far=2.16
const straight=far-near,curve=Math.PI*r
export const petLoopLength=2*(straight+curve)
export function petWalkPose(distance){
  let d=((distance%petLoopLength)+petLoopLength)%petLoopLength
  if(d<straight)return {x:centerX+r,z:near+d,yaw:0}
  d-=straight
  if(d<curve){const a=d/r;return {x:centerX+r*Math.cos(a),z:far+r*Math.sin(a),yaw:-a}}
  d-=curve
  if(d<straight)return {x:centerX-r,z:far-d,yaw:-Math.PI}
  d-=straight
  const a=Math.PI+d/r
  return {x:centerX+r*Math.cos(a),z:near+r*Math.sin(a),yaw:-a}
}
