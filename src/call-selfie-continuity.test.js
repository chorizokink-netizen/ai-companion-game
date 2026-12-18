import test from 'node:test';
import assert from 'node:assert/strict';
import {continuitySelfieFiles,continuitySelfieRequest,orderedContinuitySelfies} from './call-selfie-continuity.js';
const choices=(request,context={time:'day'})=>orderedContinuitySelfies('mira-1',context,continuitySelfieRequest(request));
const file=(time,place)=>'selfies-v5/mira-1/'+time+'-'+place+'.jpg';
test('All 16 exact portrait files, no cross-person fallback or unsafe path',()=>{
  const all=continuitySelfieFiles('mira-1');
  assert.equal(new Set(all).size,16);
  assert.deepEqual(continuitySelfieFiles('../mira-1'),[]);
  assert.deepEqual(orderedContinuitySelfies('marko-4',{time:'day'}),[]);
  assert.ok(all.every(x=>x.startsWith('selfies-v5/mira-1/')));
});
test('Ordinary and named selfies preserve call time and rotate in same album',()=>{
  assert.equal(choices('Покажи селфі')[0].file,file('day','park'));
  const first=choices('Покажи селфі з парку',{time:'dusk',scene:'cafe'})[0];
  assert.equal(first.file,file('dusk','park'));
  assert.ok(choices('Send me a selfie',first).every(x=>x.time==='dusk'));
  assert.equal(choices('Show me a selfie where you are',first)[0].file,file('dusk','library'));
});
test('Explicit time shifts and retains target location in three languages',()=>{
  for(const text of ['Покажи селфі на вечірній вулиці','Send a selfie in the street after dark','Pokaż selfie na wieczornej ulicy']){
    assert.deepEqual(choices(text).map(x=>x.file),[file('dusk','street')],text);
  }
  for(const text of ['Скинь селфі в офісі вдень','Send a selfie at the office during the day','Pokaż selfie w biurze za dnia']){
    assert.deepEqual(choices(text,{time:'dusk'}).map(x=>x.file),[file('day','office')],text);
  }
});
test('Negative places never silently shift time or allow the denied venue',()=>{
  const selected=choices('Show me a selfie at the office, not on the evening street');
  assert.deepEqual(selected.map(x=>x.file),[file('day','office')]);
  const all=choices('Send a selfie not on the street',{time:'dusk'});
  assert.equal(all.length,7);
  assert.ok(all.every(x=>x.time==='dusk'&&x.scene!=='street'));
});
test('Explicit day/night denial, contradiction and safe same-place retry',()=>{
  assert.deepEqual(choices('Send a selfie at the office, not at night',{time:'dusk'}).map(x=>x.file),[file('day','office')]);
  assert.deepEqual(choices('Send a selfie at the office at night during the day'),[]);
  assert.deepEqual(choices('Send a selfie at the office',{time:'day',scene:'office'}).map(x=>x.file),[file('day','office')]);
});
