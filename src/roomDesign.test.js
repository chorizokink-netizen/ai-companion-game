import test from 'node:test'
import assert from 'node:assert/strict'
import {decorChoices,normalizeRoomDesign,roomStyles,toggleRoomDecor} from './roomDesign.js'

test('neutral first boot does not select optional packs; old or unknown storage is discarded',()=>{
  assert.deepEqual(normalizeRoomDesign(undefined),{style:null,decor:[]})
  assert.deepEqual(normalizeRoomDesign({style:'unknown',decor:['unknown','lamp','lamp','art']}),{style:null,decor:['lamp','art']})
  assert.equal(roomStyles.length,3)
  assert.equal(decorChoices.length,5)
})
test('selected style persists independently of the five reversible decor placements',()=>{
  let state={style:'plants',decor:[]}
  for(const {id} of decorChoices)state=toggleRoomDecor(state,id)
  assert.deepEqual(state.decor,decorChoices.map(d=>d.id))
  state=toggleRoomDecor(state,'bookshelf')
  assert.deepEqual(state,{style:'plants',decor:['plant','lamp','art','cat-bed']})
  assert.deepEqual(toggleRoomDecor(state,'unknown'),state)
})
