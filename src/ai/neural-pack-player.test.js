import test from 'node:test';
import assert from 'node:assert/strict';
import {createNeuralPackPlayer} from './neural-pack-player.js';

class Video extends EventTarget {
  constructor(){super();this.dataset={};}
  paused=true;readyState=0;videoWidth=720;videoHeight=1280;duration=2;
  pauseCalls=0;playCalls=0;seekCalls=0;cursor=0;src='';frames=new Map();i=0;
  get currentTime(){return this.cursor;}
  set currentTime(t){this.seekCalls++;this.cursor=t;}
  getAttribute(){return this.src||null;}
  removeAttribute(){this.src='';}
  load(){this.readyState=0;}
  async play(){this.playCalls++;if(this.rejectPlay)throw Error('play failed');this.paused=false;}
  pause(){this.pauseCalls++;this.paused=true;}
  requestVideoFrameCallback(cb){this.frames.set(++this.i,cb);return this.i;}
  cancelVideoFrameCallback(id){this.frames.delete(id);}
  decoded(t=.04){this.readyState=4;this.cursor=t;for(const [id,cb] of this.frames){this.frames.delete(id);cb();}}
}
const reaction={id:'empathy',url:'blob:https://example.invalid/reaction'};
const speech={id:'speech',url:'blob:https://example.invalid/line'};
const tick=ms=>new Promise(r=>setTimeout(r,ms));
async function start(player,video,clip){assert.equal(player.show(clip,{loop:true}),true);await tick(0);video.decoded();}
const fit=()=>{const v=[new Video(),new Video()], player=createNeuralPackPlayer(v);return {v,player};};

test('prepares just the silent hidden back slot without playing, seeking or pausing the front',async()=>{
  const {v,player}=fit();await start(player,v[0],speech);
  const oldPauses=v[0].pauseCalls,oldSeek=v[1].seekCalls;
  assert.equal(player.prepareSilent(reaction),true);
  await tick(8);
  assert.equal(v[0].dataset.front,'true');assert.equal(v[0].pauseCalls,oldPauses);
  assert.equal(v[1].src,reaction.url);assert.equal(v[1].playCalls,0);assert.equal(v[1].seekCalls,oldSeek);
  v[1].decoded(0);
  let shown=false;
  player.show(reaction,{loop:true,warmReaction:true,onStart(){shown=true;}});
  assert.equal(shown,true);assert.equal(v[1].dataset.front,'true');assert.equal(v[1].seekCalls,oldSeek);
  player.reset();
});

test('keeps outgoing dissolve frames protected and cancels a stale warm before it starts',async()=>{
  const {v,player}=fit();await start(player,v[0],reaction);await start(player,v[1],speech);
  const abort=new AbortController(),source=v[0].src;
  assert.equal(player.prepareSilent({url:'blob:next'},{signal:abort.signal}),true);
  await tick(50);assert.equal(v[0].src,source);
  abort.abort();await tick(230);assert.equal(v[0].src,source);
  player.reset();
});

test('cold fallback still waits for a new frame and never shows the wrong staged clip',async()=>{
  const {v,player}=fit();await start(player,v[0],speech);
  player.prepareSilent(reaction);await tick(8);v[1].decoded(0);
  let shown=false;
  const other={url:'blob:other-approved'};
  player.show(other,{loop:true,warmReaction:true,onStart(){shown=true;}});
  assert.equal(v[1].src,other.url);assert.equal(shown,false);
  await tick(0);v[1].decoded();
  assert.equal(shown,true);player.reset();
});

test('failed playback after exposing a prepared frame restores the held front',async()=>{
  const {v,player}=fit();await start(player,v[0],speech);
  player.prepareSilent(reaction);await tick(8);v[1].decoded(0);v[1].rejectPlay=true;
  let failed;
  player.show(reaction,{loop:true,warmReaction:true,onFail:r=>{failed=r;}});
  await tick(0);
  assert.equal(failed.started,true);
  assert.equal(v[1].dataset.ready,'false');
  assert.equal(v[0].dataset.ready,'true');assert.equal(v[0].dataset.front,'true');
  player.reset();
});
