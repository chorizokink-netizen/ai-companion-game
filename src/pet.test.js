import test from 'node:test'
import assert from 'node:assert/strict'
import {normalizePet,petActions,petLoopLength,petWalkPose,catWalkSpeed} from './pet.js'

test('only an explicitly selected cat coat can activate the pet payload',()=>{
  for(const id of ['ginger','gray','black-white'])assert.equal(normalizePet(id),id)
  for(const id of [null,undefined,'random','__proto__',{}])assert.equal(normalizePet(id),null)
  assert.deepEqual(petActions.map(a=>a.id),['sleep','walk','sofa','purr','rub','play','pet'])
})

test('cat floor path is a continuous tangent loop travelled at the authored gait speed',()=>{
  const delta=.0001
  const p=petWalkPose(0),to=petWalkPose(petLoopLength)
  assert.deepEqual(p,to)
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
  const yawStep=(a,b)=>Math.atan2(Math.sin(b.yaw-a.yaw),Math.cos(b.yaw-a.yaw))
  for(let d=0;d<petLoopLength;d+=.013){
    const from=petWalkPose(d),end=petWalkPose(d+delta)
    assert(Math.abs(dist(from,end)-delta)<1e-6,'constant path arc speed')
    assert(Math.abs(yawStep(from,end))<.001,'no orientation snap')
    assert(from.x>=.33-1e-9&&from.x<=.97+1e-9&&from.z>=1.11-1e-9&&from.z<=2.47+1e-9,'surveyed clear corridor')
  }
  assert(Math.abs(.90*catWalkSpeed-.396)<1e-9,'one Blender foot cycle travels 396 mm')
})

test('synchronized petting preserves the independently selectable purr',()=>{
  const clip=mode=>petActions.find(action=>action.id===mode).clip
  assert.equal(clip('purr'),'cat_purr')
  assert.equal(clip('pet'),'cat_petting')
})
