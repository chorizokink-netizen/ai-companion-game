import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {createNeuralPackPlayer} from './neural-pack-player.js';

class Video extends EventTarget{
 dataset={ready:'false'};
 readyState=2;
 videoHeight=640;
 videoWidth=360;
 paused=true;
 fail=false;
 requests=new Set;
 volume=1;
 play(){if(this.fail)return Promise.reject(Error('media unavailable'));this.paused=false;return Promise.resolve()}
 pause(){this.paused=true}
 load(){}
 getAttribute(){return this.src}
 removeAttribute(){delete this.src}
 requestVideoFrameCallback(cb){this.requests.add(cb);return cb}
 cancelVideoFrameCallback(cb){this.requests.delete(cb)}
 frame(){for(const cb of [...this.requests]){this.requests.delete(cb);cb()}}
}
const asset=id=>({id,url:'https://test.example/'+id+'.mp4'});

test('retains the old decoded frame until the replacement renders and covers it',async()=>{
  const front=new Video(),back=new Video(),seen=[];
  const player=createNeuralPackPlayer([front,back],{onFrame:item=>seen.push(item.id)});
  assert.equal(player.show(asset('listen'),{loop:true}),true);
  await Promise.resolve();
  front.frame();
  assert.equal(front.dataset.ready,'true');
  assert.equal(front.muted,true);

  let playing=0;
  player.show(asset('hello'),{audible:true,onStart(){playing++}});
  await Promise.resolve();
  assert.equal(front.dataset.ready,'true');
  assert.equal(front.paused,true);
  assert.equal(back.dataset.ready,'false');
  assert.equal(playing,0);
  back.frame();
  assert.equal(back.dataset.ready,'true');
  assert.equal(back.dataset.front,'true');
  assert.equal(back.muted,false);
  assert.equal(front.dataset.ready,'true');
  assert.equal(playing,1);
  await wait(240);
  assert.equal(front.dataset.ready,'false');
  assert.deepEqual(seen,['listen','hello']);
  player.reset();
});

test('decode failure or interruption does not replace the good frame',async()=>{
  const front=new Video(),back=new Video();
  const player=createNeuralPackPlayer([front,back]);
  player.show(asset('listen'),{loop:true});
  await Promise.resolve();
  front.frame();
  back.fail=true;
  const fail=new Promise(resolve=>player.show(asset('hello'),{audible:true,onFail:resolve}));
  assert.deepEqual(await fail,{started:false});
  assert.equal(front.dataset.ready,'true');
  assert.equal(back.dataset.ready,'false');
  back.fail=false;
  const controller=new AbortController();
  player.show(asset('bye'),{signal:controller.signal});
  await Promise.resolve();
  controller.abort();
  back.frame();
  assert.equal(front.dataset.ready,'true');
  assert.equal(back.dataset.ready,'false');
  player.reset();
});

test('audible playback before the first painted frame marks failure as started',async()=>{
  const front=new Video(),back=new Video();
  const player=createNeuralPackPlayer([front,back]);
  player.show(asset('listen'),{loop:true});
  await Promise.resolve();
  front.frame();
  const failure=new Promise(resolve=>player.show(asset('hello'),{audible:true,onFail:resolve}));
  // play() succeeded but rVFC is still queued; an audible start can't be replayed.
  await Promise.resolve();
  back.dispatchEvent(new Event('error'));
  assert.deepEqual(await failure,{started:true});
  assert.equal(front.dataset.ready,'true');
  assert.equal(back.dataset.ready,'false');
  player.reset();
});
