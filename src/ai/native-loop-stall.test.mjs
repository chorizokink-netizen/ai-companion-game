import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeLoopStall} from './native-loop-stall.mjs';
test('only seek on sustained native loop-boundary stall, never during ordinary looping',()=>{
 let time=0;const actions=[],watch=nativeLoopStall({now:()=>time,recover:x=>actions.push(x)});
 const sample=(position,ms,extra={})=>{time=ms;watch.sample({time:position,duration:9,...extra});};
 sample(8.9,0);sample(0,200);sample(.2,400);sample(.4,600);
 assert.equal(actions.length,0);
 sample(0,800);sample(0,1400);sample(0,1800);
 assert.equal(actions.length,1);assert.equal(actions[0].target,1/30);
 sample(.033,2000);sample(.033,3400);sample(.033,5000);
 assert.equal(actions.length,1,'no repeated seeks without actual progress');
 sample(.2,5200);sample(8.99,5300);sample(8.99,6300);
 assert.equal(actions.length,2,'a later distinct stall can recover');
});
test('hidden state and transient seeking are not false stalls; sustained boundary seek recovery is bounded',()=>{
 let now=0,calls=0;const watch=nativeLoopStall({now:()=>now,recover:()=>calls++});
 for(now=0;now<8000;now+=250)watch.sample({time:0,duration:9,hidden:true});
 for(;now<10000;now+=250)watch.sample({time:0,duration:9,seeking:true});
 assert.equal(calls,0);
 for(;now<15000;now+=250)watch.sample({time:0,duration:9,seeking:true});
 assert.equal(calls,1);
});
