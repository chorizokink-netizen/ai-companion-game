import test from 'node:test'
import assert from 'node:assert/strict'
import {budgetStep,callPixelTiers} from './frameBudget.js'

test('slow calls starting at DPR 0.90 never step upward',()=>{
  const state={tier:1,slow:0,quick:0}
  const response=Array.from({length:8},()=>budgetStep(state,18,true)).filter(x=>x!==null)
  assert.equal(callPixelTiers[1],.90)
  assert.equal(response[0],.72)
  assert.ok(response.every((n,i)=>n<(response[i-1]??.90)))
  assert.equal(response.at(-1),.50)
})
test('steady 30 FPS holds an already low tier, and brief fast bursts do not bounce back',()=>{
  const state={tier:6,slow:0,quick:0}
  assert.equal(budgetStep(state,30,true),null)
  for(let i=0;i<21;i++)assert.equal(budgetStep(state,60,true),null)
  assert.equal(budgetStep(state,60,true),.64)
})
