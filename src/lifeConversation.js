import {dialogueIntent} from '../server/dialogue-copy.mjs'
import {smoothStep} from './lifeJourney.js'

export const emotions=['joy','thought','sadness','surprise','shySmile']
const strength={joy:.93,thought:.93,sadness:.95,surprise:.91,shySmile:.93}
export function conversationEmotion(reply='',prompt='',blocked=false){
  if(blocked)return 'thought'
  const intent=dialogueIntent(prompt)
  const text=(prompt+' '+reply.slice(0,160)).toLowerCase()
  if(intent==='sad'||/(?:мені шкода|сумно|самот|відчуваю втрату|przykro|smutn|żałob|i.m sorry|grief|heartbroken)/u.test(text))return 'sadness'
  if(/(?:ого[!,. ]|нічого собі|здивува|справді\?|naprawdę\?|zaskocz|nie do wiary|wow\b|really\?|what a surprise)/u.test(text))return 'surprise'
  if(intent==='joy'||/(?:чудов[аоуиіе]|вітаю|радію|тішуся|świetn|gratul|cieszę|congratulations|wonderful news|so happy)/u.test(text))return 'joy'
  if(intent==='flirt'||/(?:ніяков|засором|приємно це чути|rumień|komplement|that.s sweet|i.m blushing|you.re sweet)/u.test(text))return 'shySmile'
  return 'thought'
}
export function createEmotionBlend(){
  const initial=()=>Object.fromEntries(emotions.map(id=>[id,0]))
  const weights=initial(),start=initial()
  let target=null,age=.4
  return {weights,step(next,dt){
    if(next!==target){Object.assign(start,weights);target=next;age=0}
    age=Math.min(.4,age+dt)
    const t=smoothStep(age/.4)
    for(const id of emotions)weights[id]=start[id]*(1-t)+(id===target?strength[id]*t:0)
    return weights
  }}
}
// Keep these in the same 400ms blend as the corresponding facial keys.
export function emotionLook(weights){
  const thought=weights.thought, shy=weights.shySmile
  return {x:.218*thought+.038*shy,y:.020*thought+.164*shy,
    attention:Math.min(1,thought+shy)}
}

export const gestureFor=(emotion,serial,standing)=>{
  if(emotion==='surprise')return standing?'Chat_HandGesture':'Chat_LookCamera'
  if(emotion==='thought'||emotion==='sadness')return 'Chat_HeadTilt'
  if(emotion==='shySmile')return 'Chat_LookCamera'
  return serial%2===0&&standing?'Chat_HandGesture':'Chat_Nod'
}
