import {test} from 'node:test'
import assert from 'node:assert/strict'
import {applyFaceMotion, collectFaceBindings, createFaceMotion, replaceFittedSkin, restoreFaceBindings, sampleFaceBindings} from './faceMotion.js'

test('actual bilateral blink cadence remains 3–6 seconds without relying on fixed GLB repeats',()=>{
  let seed=32829
  const motion=createFaceMotion(()=>{seed=(1664525*seed+1013904223)>>>0;return seed/2**32})
  const closures=[]
  let closed=false
  for(let i=1;i<=1800;i++){
    const m=motion.step(1/60,null)
    assert.equal(m.blinkLeft,m.blinkRight)
    const both=m.blinkLeft>.83&&m.blinkRight>.83
    if(both&&!closed)closures.push(i/60)
    closed=both
    assert.ok(Math.abs(m.gazeX)<=.045&&Math.abs(m.gazeY)<=.033)
  }
  assert.ok(closures.length>=5)
  assert.ok(closures[0]>=3&&closures[0]<=6.1)
  for(let i=1;i<closures.length;i++)assert.ok(closures[i]-closures[i-1]>=2.98&&closures[i]-closures[i-1]<=6.02)
})

test('greeting is short and gentle, and measured energy opens and closes the mouth',()=>{
  const motion=createFaceMotion(()=>.5)
  motion.greet()
  for(let i=0;i<36;i++)motion.step(1/60,null)
  assert.ok(motion.state.smile>.43&&motion.state.smile<.53)
  for(let i=0;i<12;i++)motion.step(1/60,{source:'pcm',level:.8})
  assert.ok(motion.state.open>.37&&motion.state.open<=.49)
  assert.equal(motion.state.source,'pcm')
  assert.ok(motion.state.wide>0&&motion.state.round>0)
  for(let i=0;i<125;i++)motion.step(1/60,null)
  assert.ok(motion.state.open<.01&&motion.state.smile===0)
})

test('reduced motion dampens eye motion and breath without removing blinking or speech',()=>{
  const motion=createFaceMotion(()=>.12)
  let blink=false
  for(let i=0;i<230;i++){
    const m=motion.step(1/60,{source:'pcm',level:.45},true)
    blink ||= m.blinkRight>.95
    assert.equal(m.breath,0)
    assert.equal(m.gazeX,0)
    assert.equal(m.gazeY,0)
  }
  assert.ok(blink&&motion.state.open>.22)
})

test('blink affects lashes; mouth and smile sync with beard and teeth; authored tea pose can restore',()=>{
  const mesh=(names,weights)=>({morphTargetDictionary:Object.fromEntries(names.map((name,i)=>[name,i])),morphTargetInfluences:weights})
  const body=mesh(['Blink_Left','Blink_Right','Mouth_Open','Mouth_Round','Smile'],[0,0,0,.26,.12])
  const lashes=mesh(['Blink_Left','Blink_Right'],[0,0])
  const beard=mesh(['Blink_Left','Blink_Right','Mouth_Open','Mouth_Round','Smile'],[0,0,0,.26,.12])
  const teeth=mesh(['Mouth_Open'],[0])
  const layer=collectFaceBindings({traverse:visit=>[body,lashes,beard,teeth].forEach(visit)})
  const defaults={source:'idle',blinkLeft:.88,blinkRight:.91,smile:0,open:0,round:0}
  applyFaceMotion(layer,defaults,false,false,false)
  assert.equal(body.morphTargetInfluences[3],.26)
  assert.deepEqual(lashes.morphTargetInfluences,[.88,.91])
  restoreFaceBindings(layer)
  assert.deepEqual(lashes.morphTargetInfluences,[0,0])
  body.morphTargetInfluences[3]=.27
  sampleFaceBindings(layer)
  applyFaceMotion(layer,{...defaults,source:'pcm',open:.52,round:.18,smile:.36},true,true,true)
  assert.equal(body.morphTargetInfluences[2],.52)
  assert.equal(teeth.morphTargetInfluences[0],.52)
  assert.deepEqual(beard.morphTargetInfluences,body.morphTargetInfluences)
  restoreFaceBindings(layer)
  assert.equal(body.morphTargetInfluences[3],.27)
})


test('fitted wardrobe skin retains semantic GLTF aliases after Three rebuilds numeric targets',()=>{
  const keys=['Blink_Left','Blink_Right','Mouth_Open','Mouth_Wide','Mouth_Round','Smile']
  const fitted={geometry:{name:'Fitted'},morphTargetDictionary:Object.fromEntries(keys.map((name,i)=>[name,i]))}
  const body={updateMorphTargets(){
    this.morphTargetDictionary=Object.fromEntries(keys.map((_,i)=>[i,i]))
    this.morphTargetInfluences=keys.map(()=>0)
  }}
  replaceFittedSkin(body,fitted,keys)
  assert.equal(body.geometry,fitted.geometry)
  assert.deepEqual(body.morphTargetDictionary,fitted.morphTargetDictionary)
  assert.notEqual(body.morphTargetDictionary,fitted.morphTargetDictionary)
  const bindings=collectFaceBindings({traverse:visit=>visit(body)})
  assert.equal(bindings[0][1].length,6)
})


test('low frame rate never skips the fully closed bilateral weight',()=>{
  const motion=createFaceMotion(()=>.29)
  let full=0, prior=0
  for(let i=0;i<110;i++){
    const state=motion.step(.23,null)
    assert.equal(state.blinkLeft,state.blinkRight)
    if(state.blinkLeft===1){assert.notEqual(prior,1);full++}
    prior=state.blinkLeft
  }
  assert.ok(full>=5)
})


test('call mode holds eye contact and nods while listening without talking',()=>{
  const call=createFaceMotion(()=>.29), room=createFaceMotion(()=>.29)
  let nod=0, callGaze=0, roomGaze=0
  for(let i=0;i<180;i++){
    const a=call.step(1/60,null,false,{phase:'listening',emotion:'warm'})
    const b=room.step(1/60,null)
    nod=Math.max(nod,a.nod)
    callGaze=Math.max(callGaze,Math.abs(a.gazeX))
    roomGaze=Math.max(roomGaze,Math.abs(b.gazeX))
    assert.equal(a.open,0)
  }
  assert.ok(nod>.05&&nod<.09)
  assert.ok(callGaze>0&&callGaze<roomGaze*.26)
  assert.ok(call.state.smile>.26)
})

test('call emotion and reduced-motion behavior are distinct from the speech envelope',()=>{
  const motion=createFaceMotion(()=>.5)
  for(let i=0;i<30;i++)motion.step(1/60,{source:'tts',level:.75},true,{phase:'speaking',emotion:'happy'})
  assert.ok(motion.state.smile>.24&&motion.state.open>.35)
  assert.equal(motion.state.nod,0)
  assert.equal(motion.state.tilt,0)
  for(let i=0;i<90;i++)motion.step(1/60,null,false,{phase:'listening',emotion:'concerned'})
  assert.ok(motion.state.smile<.04&&motion.state.open<.01)
  assert.ok(motion.state.tilt>.03)
})

test('Piper visemes are sampled from the audio clock without React updates; SIL resets mouth',()=>{
  let viseme='O'
  const motion=createFaceMotion(()=>.5), call={phase:'speaking',readViseme:()=>viseme}
  for(let i=0;i<15;i++)motion.step(1/60,{source:'pcm',level:.8},false,call)
  assert.ok(motion.state.round>motion.state.wide*4)
  viseme='I'
  for(let i=0;i<15;i++)motion.step(1/60,{source:'pcm',level:.8},false,call)
  assert.ok(motion.state.wide>motion.state.round*8)
  viseme='SIL'
  for(let i=0;i<35;i++)motion.step(1/60,{source:'pcm',level:.8},false,call)
  assert.ok(motion.state.open<.01)
  for(let i=0;i<15;i++)motion.step(1/60,{source:'tts',level:.8},false,call)
  assert.ok(motion.state.open>.33)
})
