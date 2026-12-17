import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
import {Texture,MeshStandardMaterial} from 'three';
import {rocketboxTopLabel,rocketboxTopKeys,rocketboxTopAt,saveRocketboxTop,rocketboxTopTexture,rocketboxWardrobePoster} from './rocketbox-wardrobe.js';
import {createRocketboxWardrobe} from './rocketbox-wardrobe-texture.js';

test('three daytime outfits, automatic night lounge from 22:00 to 06:00, cast-local preferences',()=>{
 const map=new Map(),store={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};
 assert.deepEqual(rocketboxTopKeys('female',false),['tee','forest','linen']);
 assert.deepEqual(rocketboxTopKeys('male',false),['tee','charcoal','check']);
 saveRocketboxTop('female','forest',12,store);
 assert.equal(rocketboxTopAt('female',21,store),'forest');
 assert.equal(rocketboxTopAt('male',12,store),'tee');
 for(const hour of [22,23,0,5])assert.equal(rocketboxTopAt('female',hour,store),'lounge');
 saveRocketboxTop('female','linen',23,store);
 assert.equal(rocketboxTopAt('female',6,store),'forest');
 assert.equal(rocketboxWardrobePoster('male','check'),'posters/rocketbox-wardrobe/marko-check.webp');
 assert.equal(rocketboxTopTexture('female','check'),null);
});
test('saved alternate keys resolve to the collarless replacement labels',()=>{
 assert.equal(rocketboxTopLabel('female','linen','uk'),'Світлий в’язаний джемпер');
 assert.equal(rocketboxTopLabel('male','check','uk'),'Фланелевий світшот у клітинку');
 const store={getItem:key=>key.endsWith(':female')?'linen':'check'};
 assert.equal(rocketboxTopAt('female',12,store),'linen');
 assert.equal(rocketboxTopAt('male',12,store),'check');
});
test('same under-2 MB model; alternative cloth swatches are separate 1K WebP files',()=>{
 for(const [gender,cast] of [['male','marko'],['female','mira']]){
  assert(statSync('public/avatars/'+cast+'-rb.glb').size<=2_000_000);
  for(const key of rocketboxTopKeys(gender,true).slice(1)){
   const picture=readFileSync('public/'+rocketboxTopTexture(gender,key));
   assert.equal(picture.toString('ascii',8,12),'WEBP');
   assert(picture.length<150000);
  }
 }
});
test('slow previous selection cannot overwrite the newest or keep an extra GPU texture',async()=>{
 const original=new Texture(),normal=new Texture(),top=new MeshStandardMaterial({name:'Rocketbox_Cloth',map:original,normalMap:normal});
 const skin=new MeshStandardMaterial({name:'Rocketbox_Body',map:original});
 const armature={traverse(fn){fn({material:top});fn({material:skin})}};
 const pending=[],changes=[],errors=[];
 const rig=createRocketboxWardrobe({armature,gender:'male',base:'https://example.test/',
  load:(file,signal)=>new Promise(resolve=>pending.push({file,signal,resolve})),onChange:key=>changes.push(key),onError:key=>errors.push(key)});
 const jacket=rig.select('check');assert.equal(pending.length,1);assert.equal(top.map,original);
 const tee=rig.select('charcoal');assert.equal(pending[0].signal.aborted,true);
 const newest=new Texture(),stale=new Texture();let disposed=0;
 for(const tex of [stale,newest])tex.addEventListener('dispose',()=>disposed++);
 pending[1].resolve(newest);await tee;pending[0].resolve(stale);await jacket;
 assert.equal(top.map,newest);assert.equal(top.normalMap,null);assert.equal(skin.map,original);assert.equal(disposed,1);
 await rig.select('tee');assert.equal(top.map,original);assert.equal(top.normalMap,normal);assert.equal(disposed,2);
 assert.deepEqual(changes,['charcoal','tee']);assert.deepEqual(errors,[]);rig.dispose();
});
