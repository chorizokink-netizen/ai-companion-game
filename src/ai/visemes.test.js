import test from 'node:test'
import assert from 'node:assert/strict'
import {normalizeVisemeTimings,estimateVisemes,sampleVisemes,createVisemeClock} from './visemes.js'
test('eight mouth shapes in measured, ordered milliseconds; gaps are silent',()=>{
  const t=normalizeVisemeTimings([{startMs:40,endMs:100,viseme:'FV'},{startMs:140,endMs:190,viseme:'A'}])
  assert.deepEqual(t.map(x=>x.viseme),['Rest','FV','Rest','A'])
  assert.deepEqual(sampleVisemes(t,100),{from:'FV',to:'Rest',mix:0})
  assert.equal(sampleVisemes(t,168).to,'A')
  for(const x of [[{startMs:6,endMs:2,viseme:'A'}],[{startMs:2,endMs:6,viseme:'Z'}], [{startMs:2,endMs:6,viseme:'A'},{startMs:5,endMs:8,viseme:'I'}]])
    assert.equal(normalizeVisemeTimings(x),null)
})
test('multilingual estimators include lip closures and resync to spoken boundaries',()=>{
  assert(estimateVisemes('Мама, фіолетове небо','uk').spans.some(x=>x.viseme==='MBP'))
  assert(estimateVisemes('phone','en').spans.some(x=>x.viseme==='FV'))
  assert(estimateVisemes('woda','pl').spans.some(x=>x.viseme==='FV'))
  let now=0
  const clock=createVisemeClock('Мамо Фіно','uk',()=>now)
  assert.equal(clock.read(),null)
  clock.start();now=540
  clock.boundary(5)
  assert.equal(clock.read().to,'FV')
  clock.stop();assert.equal(clock.read(),null)
})
