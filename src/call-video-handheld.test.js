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
test('six safe portrait slots each have six distinct locations and a no-repeat rotation',()=>{
  assert.deepEqual(videoSelfieScenes,['park','library','kitchen','window','street','cafe']);
  for(const id of ['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3']){
    const files=videoSelfieFiles(id);
    assert.equal(new Set(files).size,6);
    assert.deepEqual(files.slice(0,2),['selfies-v3/'+id+'/park.jpg','selfies-v3/'+id+'/library.jpg']);
    assert.ok(files.slice(2).every(file=>file.startsWith('selfies-v2/'+id+'/')));
    assert.deepEqual(selfieOrder(files.length,-1),[0,1,2,3,4,5]);
    for(let i=0;i<files.length;i++){
      assert.deepEqual(selfieOrder(files.length,i),[1,2,3,4,5].map(step=>(i+step)%files.length));
    }
  }
  assert.deepEqual(videoSelfieFiles('../other'),[]);
  assert.deepEqual(selfieOrder(0),[]);
});
