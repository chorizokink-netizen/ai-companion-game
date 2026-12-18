import test from 'node:test';
import assert from 'node:assert/strict';
import {readVideoHandheld,saveVideoHandheld,selfieLooks,selfieOrder,videoSelfieFiles} from './call-video-handheld.js';
test('the video-only setting defaults on and persists independently',()=>{
  const vals=new Map(),storage={getItem:k=>vals.get(k),setItem:(k,v)=>vals.set(k,v)};
  assert.equal(readVideoHandheld(storage),true);
  saveVideoHandheld(storage,false);assert.equal(readVideoHandheld(storage),false);
  saveVideoHandheld(storage,true);assert.equal(readVideoHandheld(storage),true);
  assert.equal(readVideoHandheld(null),true);
});
test('six safe portrait slots each have three different source states and a no-repeat rotation',()=>{
  assert.equal(new Set(selfieLooks.map(x=>x.state)).size,3);
  assert.equal(new Set(selfieLooks.map(x=>x.roll)).size,3);
  for(const id of ['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3']){
    const files=videoSelfieFiles(id);
    assert.equal(new Set(files).size,3);assert.ok(files.every(file=>file.startsWith('selfies-v1/'+id+'/')));
    assert.deepEqual(selfieOrder(files.length,-1),[0,1,2]);
    for(let i=0;i<3;i++)assert.deepEqual(selfieOrder(3,i),[(i+1)%3,(i+2)%3]);
  }
  assert.deepEqual(videoSelfieFiles('../other'),[]);
  assert.deepEqual(selfieOrder(0),[]);
});
