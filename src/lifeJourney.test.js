import test from 'node:test'
import assert from 'node:assert/strict'
import {journeyPlan,seatOffset,standingPose,turnDelta,WALK_SPEED} from './lifeJourney.js'
import {conversationEmotion,createEmotionBlend,emotionLook,gestureFor} from './lifeConversation.js'

const anchors={
  room:{x:-.16,y:.008,z:2.01,yaw:.10}, cook:{x:2.14,y:.008,z:-1.998,yaw:Math.PI},
  movie:{x:-2.47,y:.008,z:.84,yaw:Math.PI/2},game:{x:-1.87,y:.008,z:-1.064,yaw:Math.PI},
  tea:{x:2.15,y:.008,z:-1.23,yaw:Math.PI/2},paint:{x:1.22,y:.008,z:1.59,yaw:0},
}
test('selected destinations stage their rise, planted gait, shortest turns and sit in order',()=>{
  for(const [from,origin] of Object.entries(anchors))for(const [to,end] of Object.entries(anchors)){
    if(from===to){assert.deepEqual(journeyPlan(from,to,origin,end),[]);continue}
    const steps=journeyPlan(from,to,origin,end)
    if(seatOffset[from])assert.equal(steps[0].kind,'rise')
    if(seatOffset[to])assert.equal(steps.at(-1).kind,'sit')
    for(const action of steps){
      if(action.kind==='turn')assert.ok(Math.abs(action.angle)<=Math.PI*.5+.00001)
      if(action.kind==='walk')assert.ok(Math.abs(action.distance/action.duration-WALK_SPEED)<1e-8)
    }
    const walking=steps.filter(s=>s.kind==='walk')
    const start=standingPose(origin,from),finish=standingPose(end,to)
    assert.ok(Math.hypot(walking[0].x-start.x,walking[0].z-start.z)<.001)
    assert.ok(Math.hypot(walking.at(-1).nx-finish.x,walking.at(-1).nz-finish.z)<.065)
  }
  assert.ok(Math.abs(turnDelta(Math.PI-.05,-Math.PI+.05)-.1)<1e-8)
  assert.ok(Math.abs(standingPose(anchors.movie,'movie').x+1.95)<1e-8)
})
test('walk center lines stay clear of sofa and coffee table',()=>{
  for(const [from,origin] of Object.entries(anchors))for(const [to,end] of Object.entries(anchors)){
    for(const leg of journeyPlan(from,to,origin,end).filter(s=>s.kind==='walk')){
      for(let i=0;i<=100;i++){
        const s=i/100,x=leg.x+(leg.nx-leg.x)*s,z=leg.z+(leg.nz-leg.z)*s
        assert.ok(!(x>-1.46&&x<-.18&&z>.17&&z<1.45),from+' → '+to+' enters the coffee table')
        assert.ok(!(x<-1.97&&z>-.42&&z<2.10),from+' → '+to+' enters the sofa')
      }
    }
  }
})
test('conversation reacts with five tones and blends continuously in 400ms',()=>{
  assert.equal(conversationEmotion('Я рада за тебе!', 'Мене підвищили, чудова новина!'),'joy')
  assert.equal(conversationEmotion('Хочу послухати більше.', 'Я отримала чудову новину, мене підвищили!'),'joy')
  assert.equal(conversationEmotion('Ого! Такого я не чекала.'),'surprise')
  assert.equal(conversationEmotion('Мені шкода, що так сталося.'),'sadness')
  assert.equal(conversationEmotion('Мені приємно це чути.'),'shySmile')
  assert.equal(conversationEmotion('Хм, дай мені подумати.'),'thought')
  assert.equal(conversationEmotion('Ого!', '',true),'thought')
  const blend=createEmotionBlend()
  assert.equal(blend.step('joy',0).joy,0)
  assert.equal(blend.step('joy',.20).joy,.465)
  assert.equal(blend.step('joy',.20).joy,.93)
  assert.equal(blend.step('thought',.20).joy,.465)
  assert.equal(blend.weights.thought,.465)
  assert.equal(blend.step('thought',.20).joy,0)
  assert.equal(blend.weights.thought,.93)
  assert.equal(blend.step(null,.4).thought,0)
  const thinking=emotionLook(blend.step('thought',.4))
  assert.ok(thinking.x>.19&&thinking.y<.03)
  const shy=emotionLook(blend.step('shySmile',.4))
  assert.ok(shy.y>.14&&shy.x<.05)
  assert.equal(gestureFor('surprise',2,true),'Chat_HandGesture')
  assert.equal(gestureFor('surprise',2,false),'Chat_LookCamera')
})
