import test from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute,Uint16BufferAttribute} from 'three'
import {applyPhysiqueGeometry,physiquePoint,fitPhysiqueProp} from './avatar-physique.js'

test('physique widens and narrows the waist while leaving face, hands and shoes alone',()=>{
  for(const gender of ['man','woman']){
    const p=[.167,1.04,.127]
    assert.ok(physiquePoint(...p,'full',gender)[0]>.194)
    assert.ok(physiquePoint(...p,'lean',gender)[0]<.149)
    assert.deepEqual(physiquePoint(...p,'standard',gender),p)
    for(const edge of [[.06,1.59,.082],[.43,1.06,.22],[.17,.064,.11]]){
      for(const type of ['lean','full'])assert.deepEqual(physiquePoint(...edge,type,gender),edge)
    }
  }
})

test('the v15 sculpt changes upper-arm thickness in both genders without changing cuffs',()=>{
  for(const gender of ['man','woman']){
    const bicep=(type)=>
      physiquePoint(.334,1.305,.060,type,gender)[2]-
      physiquePoint(.334,1.305,-.032,type,gender)[2]
    assert.ok(bicep('full')/bicep('lean')>1.36)
    const cuff=[.465,1.065,.169]
    assert.deepEqual(physiquePoint(...cuff,'full',gender),cuff)
    assert.deepEqual(physiquePoint(...cuff,'lean',gender),cuff)
  }
})

test('shared physique field stays orientation-preserving throughout the fit envelope',()=>{
  const epsilon=.0001
  let minimum=1
  for(const gender of ['man','woman'])for(const type of ['lean','full']){
    for(let i=0;i<69;i++)for(let j=0;j<68;j++)for(let k=0;k<19;k++){
      const x=-.68+i*.020,y=.13+j*.020,z=-.225+k*.025
      const p=physiquePoint(x,y,z,type,gender)
      const u=physiquePoint(x+epsilon,y,z,type,gender)
      const v=physiquePoint(x,y,z+epsilon,type,gender)
      const determinant=((u[0]-p[0])*(v[2]-p[2])-(v[0]-p[0])*(u[2]-p[2]))/epsilon**2
      minimum=Math.min(minimum,determinant)
    }
  }
  assert.ok(minimum>.30, `Positive field Jacobian, got ${minimum}`)
})

test('fitted geometry keeps authored skin weights, facial keys and normalized shading',()=>{
  const g=new BufferGeometry()
    .setAttribute('position',new Float32BufferAttribute([-.17,1.05,.10,.17,1.05,.10,.05,1.55,.09],3))
    .setAttribute('normal',new Float32BufferAttribute([0,0,1,0,0,1,0,0,1],3))
    .setAttribute('tangent',new Float32BufferAttribute([1,0,0,1,1,0,0,1,1,0,0,-1],4))
    .setAttribute('skinIndex',new Uint16BufferAttribute([1,2,0,0,1,2,0,0,7,0,0,0],4))
    .setAttribute('skinWeight',new Float32BufferAttribute([.55,.45,0,0,.62,.38,0,0,1,0,0,0],4))
  g.morphTargetsRelative=true
  const face=new Float32BufferAttribute([0,0,0,0,0,0,0,.001,0],3);face.name='Blink_Left'
  g.morphAttributes.position=[face]
  assert.equal(applyPhysiqueGeometry(g,'standard','woman'),g)
  const h=applyPhysiqueGeometry(g,'full','woman')
  assert.notEqual(h,g)
  assert.ok(h.attributes.position.getX(1)>g.attributes.position.getX(1))
  for(const kind of ['skinIndex','skinWeight'])assert.deepEqual(h.attributes[kind].array,g.attributes[kind].array)
  assert.equal(h.morphAttributes.position[0].name,'Blink_Left')
  assert.deepEqual(h.morphAttributes.position[0].array,face.array)
  assert.equal(h.attributes.tangent.getW(2),-1)
  for(const kind of ['normal','tangent'])for(let i=0;i<3;i++){
    const a=h.attributes[kind]
    assert.ok(Math.abs(Math.hypot(a.getX(i),a.getY(i),a.getZ(i))-1)<1e-6)
  }
})


test('retucks only the fuller male cinema blanket and keeps the effect idempotent',()=>{
  const make=name=>({name,scale:{x:1},position:{y:0},rotation:{x:0}})
  for(const [name,type,male] of [['MovieBlanket','lean',true],['MovieBlanket','full',false],['MovieBowl','full',true]]){
    const node=make(name)
    assert.equal(fitPhysiqueProp(node,type,male),node)
    assert.deepEqual(node,make(name))
  }
  const b=make('MovieBlanket')
  fitPhysiqueProp(b,'full',true);fitPhysiqueProp(b,'full',true)
  assert.deepEqual(b,{name:'MovieBlanket',scale:{x:1.07},position:{y:.026},rotation:{x:.040}})
})
