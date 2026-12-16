const TAU=Math.PI*2
export const callBeats=['hello','bye','nod','mhm','surprise','think','hair','cheek']
export const pauseBeat=(count,text='')=>/[!?]\s*$/.test(text)?'surprise':count%2===0?'nod':'mhm'
export const restingBeats=['think','cheek','hair']
const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)}
// 1.62 of each 5.4 seconds away, with short, eased saccades on either edge.
export function callGaze(t,beat,phase){
  const cycle=Math.floor(t/5.4), local=t-cycle*5.4, sign=cycle%2===0?1:-1
  const glance=smooth((local-2.27)/.10)*smooth((4.11-local)/.12)
  const thinking=['think','cheek','hair'].includes(beat)?smooth((phase-.15)/.18)*smooth((.86-phase)/.17):0
  const amount=Math.max(glance,thinking)
  const fix=Math.sin(t*TAU*.79)*.007+Math.sin(t*TAU*.37)*.005
  return {x:fix+sign*.115*glance-.070*thinking,y:-.042*glance-.035*thinking,away:amount>.5}
}
export const reactionEmotion=beat=>({hello:'joy',bye:'shySmile',mhm:'shySmile',surprise:'surprise',think:'thought',cheek:'thought'}[beat]??null)
