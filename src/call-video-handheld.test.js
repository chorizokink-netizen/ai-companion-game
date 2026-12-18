import test from 'node:test';
import assert from 'node:assert/strict';
import {readVideoHandheld,saveVideoHandheld,videoSelfieScenes,selfieOrder,videoSelfieFiles} from './call-video-handheld.js';
test('the video-only setting defaults on and persists independently',()=>{
  const vals=new Map(),storage={getItem:k=>vals.get(k),setItem:(k,v)=>vals.set(k,v)};
  assert.equal(readVideoHandheld(storage),true);
  saveVideoHandheld(storage,false);assert.equal(readVideoHandheld(storage),false);
  saveVideoHandheld(storage,true);assert.equal(readVideoHandheld(storage),true);
  assert.equal(readVideoHandheld(null),true);
});
test('six safe portrait slots each have four distinct locations and a no-repeat rotation',()=>{
  assert.deepEqual(videoSelfieScenes,['kitchen','window','street','cafe']);
  for(const id of ['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3']){
    const files=videoSelfieFiles(id);
    assert.equal(new Set(files).size,4);assert.ok(files.every(file=>file.startsWith('selfies-v2/'+id+'/')));
    assert.deepEqual(selfieOrder(files.length,-1),[0,1,2,3]);
    for(let i=0;i<4;i++)assert.deepEqual(selfieOrder(4,i),[(i+1)%4,(i+2)%4,(i+3)%4]);
  }
  assert.deepEqual(videoSelfieFiles('../other'),[]);
  assert.deepEqual(selfieOrder(0),[]);
});
