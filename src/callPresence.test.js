import test from 'node:test'
import assert from 'node:assert/strict'
import {callGaze,pauseBeat,reactionEmotion,restingBeats} from './callPresence.js'

test('camera fixation is about 70% in the unprompted listening cycle',()=>{
  let away=0
  for(let i=0;i<1080;i++)away+=Number(callGaze(i/100).away)
  assert.ok(Math.abs((1-away/1080)-.7)<.025)
  assert.ok(callGaze(.01).x!==callGaze(.02).x)
  assert.ok(callGaze(2.9).x*callGaze(8.3).x<0)
  assert.equal(callGaze(.3,'think',.48).away,true)
})
test('actual pauses select a small acknowledgement or raised-brow surprise',()=>{
  assert.equal(pauseBeat(0),'nod')
  assert.equal(pauseBeat(1),'mhm')
  assert.equal(pauseBeat(2,'Really?!'),'surprise')
  assert.equal(reactionEmotion('mhm'),'shySmile')
  assert.equal(reactionEmotion('surprise'),'surprise')
  assert.deepEqual(restingBeats,['think','cheek','hair'])
})
