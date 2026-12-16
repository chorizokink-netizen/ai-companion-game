import test from 'node:test'
import assert from 'node:assert/strict'
import {Color,MeshPhysicalMaterial,Texture} from 'three'
import {applyRoomStyle,mapRoomStyleRole,roomBackdrops} from './room-style-materials.js'

test('style mesh roles disambiguate floor wood, window curtains and the sofa cushion',()=>{
  const role=(n,name)=>mapRoomStyleRole({name:n}, {name})
  assert.equal(role('Architecture_3','Oak • open grain'),'Style_Floor0')
  assert.equal(role('GameTable_1','Oak • open grain'),'Style_Wood')
  assert.equal(role('Window_3','Oat bouclé'),'Style_Curtain')
  assert.equal(role('Sofa_2','Oat bouclé'),'Style_Accent')
  assert.equal(role('Seat','Original sofa rust, matched upholstery'),'Style_Cinema')
  assert.equal(role('RoomGlass','Off • television glass'),null)
  assert.equal(new Set(Object.values(roomBackdrops).map(x=>x.wall)).size,3)
})

test('palette swap does not discard the baked lightmap, mesh UVs or custom lighting',()=>{
  const baked=new Texture()
  baked.channel=1
  const initial=new MeshPhysicalMaterial({color:'#fff',lightMap:baked,lightMapIntensity:1.22})
  const custom=shader=>shader
  initial.onBeforeCompile=custom
  const map=new Texture()
  const swatch=new MeshPhysicalMaterial({color:'#657b50',map,roughness:.91,specularIntensity:.05})
  assert.equal(applyRoomStyle(initial,swatch),initial)
  assert.equal(initial.color.getHex(),new Color('#657b50').getHex())
  assert.equal(initial.map,map)
  assert.equal(initial.lightMap,baked)
  assert.equal(initial.lightMap.channel,1)
  assert.equal(initial.lightMapIntensity,1.22)
  assert.equal(initial.onBeforeCompile,custom)
  assert.equal(initial.roughness,.91)
  assert.equal(initial.specularIntensity,.05)
})
