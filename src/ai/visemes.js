/** Shared TTS interchange: [{startMs,endMs,viseme}], absolute from audio start.
 * Text estimates use word-boundary callbacks when provided by the browser. */
export const visemeNames=['A','E','I','O','U','MBP','FV','Rest']
const known=new Set(visemeNames)
const moment=()=>performance.now()
const letters={
  a:'A',а:'A',ą:'O',я:'A',e:'E',е:'E',є:'E',э:'E',ę:'E',
  i:'I',і:'I',ї:'I',и:'I',y:'I',ы:'I',j:'I',й:'I',
  o:'O',о:'O',u:'U',у:'U',ю:'U',ó:'U',w:'FV',в:'FV',ф:'FV',f:'FV',v:'FV',
  m:'MBP',b:'MBP',p:'MBP',м:'MBP',б:'MBP',п:'MBP',
}
const pairs={oo:'U',ee:'I',ea:'I',ou:'O',ow:'O',oi:'O',ai:'E',ay:'E',ph:'FV'}
const quiet={'!':220,'?':220,'.':210,',':120,';':125,':':125,'—':155}
export function normalizeVisemeTimings(input){
  if(!Array.isArray(input)||!input.length||input.length>1050)return null
  let end=0
  const result=[]
  for(const item of input){
    const {startMs,endMs,viseme}=item??{}
    if(!known.has(viseme)||!Number.isFinite(startMs)||!Number.isFinite(endMs)||
      startMs<end||endMs<=startMs||endMs>60000)return null
    if(startMs>end)result.push({startMs:end,endMs:startMs,viseme:'Rest'})
    result.push({startMs,endMs,viseme});end=endMs
  }
  return result
}
export function estimateVisemes(text,lang='uk'){
  let time=0
  const spans=[],words=new Map()
  const push=(viseme,duration)=>{
    spans.push({viseme,startMs:time,endMs:time+duration})
    time+=duration
  }
  for(const m of String(text).toLocaleLowerCase().matchAll(/[\p{L}\p{N}]+(?:[’'][\p{L}]+)?|[.,!?;:—]/gu)){
    if(quiet[m[0]]){push('Rest',quiet[m[0]]);continue}
    words.set(m.index,time)
    let chars=Array.from(m[0]), shapes=[]
    for(let i=0;i<chars.length;i++){
      const c=chars[i],pair=lang==='en'?pairs[c+(chars[i+1]??'')]:null
      if(pair){shapes.push(pair);i++}
      else shapes.push(c==='w'&&lang==='en'?'U':letters[c]||null)
    }
    const vowel=shapes.find(s=>s&&s!=='MBP'&&s!=='FV')
    let last=vowel||'Rest'
    for(let i=0;i<shapes.length;i++){
      const s=shapes[i]
      if(!s){const next=shapes[i+1];push(next==='MBP'||next==='FV'?'Rest':last,34);continue}
      const closure=s==='MBP'||s==='FV'
      push(s,closure?47:88);last=closure?last:s
    }
    push('Rest',34)
  }
  return {spans,words,duration:time}
}
const ease=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)}
const rest=Object.freeze({from:'Rest',to:'Rest',mix:1})
export function sampleVisemes(spans,t){
  if(!spans?.length||t<0||t>=spans.at(-1).endMs+44)return rest
  let lo=0,hi=spans.length
  while(lo<hi){const mid=(lo+hi)>>1;if(spans[mid].endMs<=t)lo=mid+1;else hi=mid}
  if(lo===spans.length)return {from:spans.at(-1).viseme,to:'Rest',mix:ease((t-spans.at(-1).endMs)/44)}
  const here=spans[lo],prev=spans[lo-1]?.viseme??'Rest'
  if(t<here.startMs)return rest
  const width=Math.min(43,(here.endMs-here.startMs)*.48)
  return {from:prev,to:here.viseme,mix:ease((t-here.startMs)/width)}
}
export function createVisemeClock(text,lang,clock=moment){
  const estimated=estimateVisemes(text,lang)
  let origin=null
  return {
    start(){origin=clock()},
    stop(){origin=null},
    boundary(charIndex){
      const offset=estimated.words.get(charIndex)
      if(origin!==null&&offset!==undefined)origin=clock()-offset
    },
    read(){return origin===null?null:sampleVisemes(estimated.spans,clock()-origin)}
  }
}
