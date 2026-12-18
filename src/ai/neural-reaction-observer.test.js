import test from 'node:test';
import assert from 'node:assert/strict';
import {observeNeuralReaction} from './neural-reaction-observer.js';

function setup(){
 let now=100,next=0;
 const pending=new Map(),values=[],signal=new AbortController();
 const css={display:'block',visibility:'visible',opacity:'0'};
 const video={readyState:2,videoWidth:720,videoHeight:1280,dataset:{ready:'true',front:'true'}};
 const trace=observeNeuralReaction({notify:value=>values.push(value),portrait:'mira-1',clip:'smile',
   signal:signal.signal,now:()=>now,style:()=>css,isDocumentVisible:()=>true,
   frame:fn=>{pending.set(++next,fn);return next;},cancelFrame:id=>pending.delete(id)});
 const tick=()=>{now+=16;const next=[...pending.values()];pending.clear();for(const fn of next)fn();};
 return {trace,pending,values,css,video,signal,tick};
}

test('probe is off by default and ignores an already-aborted call',()=>{
 assert.equal(observeNeuralReaction(),null);
 const c=new AbortController();c.abort();
 assert.equal(observeNeuralReaction({notify(){},signal:c.signal}),null);
});

test('decoded footage is not counted until visible CSS and a later paint opportunity',()=>{
 const t=setup();t.trace.media(t.video);t.tick();assert.equal(t.values.length,0);
 t.css.opacity='0.24';t.tick();assert.equal(t.values.length,0);
 t.tick();assert.equal(t.values.length,0);
 t.css.opacity='1';t.tick();
 assert.deepEqual(t.values,[{portrait:'mira-1',clip:'smile',status:'visible',signalAt:100,decodedAt:100,visibleAt:148,fullAt:164,warmedFrame:false,ms:48,fullMs:64}]);
});

test('abort removes the animation frame and cannot leak a measurement into the next call',()=>{
 const t=setup();t.trace.media(t.video);t.signal.abort();assert.equal(t.pending.size,0);
 t.css.opacity='1';t.tick();assert.equal(t.values.length,1);assert.equal(t.values[0].status,'cancelled');
});
