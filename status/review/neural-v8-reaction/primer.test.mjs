import test from "node:test";
import assert from "node:assert/strict";
import {makeReactionPrimer} from "../../../src/ai/neural-idle-reaction-primer.mjs";

class Media extends EventTarget {
 readyState = 1;
 seeking = false;
 cursor = 0;
 callbacks = new Map();
 played = 0;
 paused = true;
 nextId = 0;
 get currentTime(){ return this.cursor; }
 set currentTime(value) {
  this.cursor = value;
  this.seeking = true;
  queueMicrotask(() => { this.seeking = false; this.dispatchEvent(new Event("seeked")); });
 }
 requestVideoFrameCallback(cb) { const id=++this.nextId;this.callbacks.set(id,cb);return id; }
 cancelVideoFrameCallback(id) { this.callbacks.delete(id); }
 pause() { this.paused = true; }
 async play() { this.played++;this.paused = false; }
 async frame() {
  await new Promise(resolve=>setImmediate(resolve));
  this.readyState=4;
  this.cursor=.04;
  for(const [id,cb] of this.callbacks){this.callbacks.delete(id);cb();}
 }
}

test("actual decoded callback, then pause and rewind the same video", async () => {
 const media=new Media(), primer=makeReactionPrimer(media);
 const task=primer.start();
 assert.equal(primer.start(),task);
 assert.equal(primer.prepared,false);
 await media.frame();
 assert.equal(await task,true);
 assert.equal(media.currentTime,0);
 assert.equal(media.paused,true);
 assert.equal(primer.take(),true);
 assert.equal(primer.take(),false);
 assert.equal(media.played,1);
});

test("urgent request cancels priming instead of waiting for it", async () => {
 const media=new Media(), primer=makeReactionPrimer(media);
 const task=primer.start();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(media.callbacks.size,1);
 assert.equal(primer.take(),false);
 assert.equal(await task,false);
 assert.equal(media.callbacks.size,0);
 assert.equal(media.paused,true);
});

test("autoplay denial leaves the normal reaction route available", async () => {
 const media=new Media(), primer=makeReactionPrimer(media);
 media.play=async()=>{throw Error("Autoplay denied");};
 assert.equal(await primer.start(),false);
 assert.equal(primer.prepared,false);
 assert.equal(media.callbacks.size,0);
});

test("the transition leaves the outgoing canvas frozen and reveals only a decoded video", async ()=>{
 const {makeIdleReactionLayers}=await import("../../../src/ai/neural-idle-reaction-layers.mjs");
 const reaction={readyState:1,videoWidth:0,style:{}},listen={},speech={}, draws=[];
 const layers=makeIdleReactionLayers({},reaction,{},null,()=>({draw:source=>{draws.push(source);return true;},close(){}}));
 assert.equal(layers.draw(listen,{}),true);
 assert.equal(reaction.style.opacity,"0");
 assert.equal(layers.holdOutgoing(),true);
 assert.equal(layers.draw(reaction,{},0,.24),false);
 assert.equal(reaction.style.opacity,"0");
 reaction.readyState=2;reaction.videoWidth=720;
 assert.equal(layers.draw(reaction,{},0,.24),true);
 assert.deepEqual(draws,[listen]);
 assert.equal(reaction.style.opacity,"0.24");
 assert.equal(layers.draw(reaction,{},0,1),true);
 assert.equal(reaction.style.opacity,"1");
 assert.equal(layers.draw(speech,{}),true);
 assert.deepEqual(draws,[listen,speech]);
 assert.equal(reaction.style.opacity,"0");
});

test("already decoded zero frame is taken without forcing a decoder to play",async()=>{
 const media=new Media();
 media.readyState=2;
 const primer=makeReactionPrimer(media);
 assert.equal(await primer.start(),true);
 assert.equal(primer.take(),true);
 assert.equal(media.played,0);
});
