import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeLoopStall} from './native-loop-stall.mjs';
test('one seek then one reload for a sustained boundary stall, never during ordinary looping',()=>{
 let time=0;const actions=[],watch=nativeLoopStall({now:()=>time,recover:x=>actions.push(x)});
 const sample=(position,ms,extra={})=>{time=ms;watch.sample({time:position,duration:9,...extra});};
 sample(8.9,0);sample(0,200);sample(.2,400);sample(.4,600);
 assert.equal(actions.length,0);
 sample(0,800);sample(0,1400);sample(0,1800);
 assert.equal(actions.length,1);assert.equal(actions[0].action,'seek');assert.equal(actions[0].target,1/30);
 sample(.033,2000);sample(.033,3400);sample(.033,3500);sample(.033,5000);
 assert.equal(actions.length,2);assert.equal(actions[1].action,'reload');
 sample(.033,6000);assert.equal(actions.length,2,'no repeated reload without actual progress');
 sample(.2,6200);sample(8.99,6300);sample(8.99,7300);
 assert.equal(actions.length,3,'later distinct stall can recover');
});
test('hidden state and transient seeking are not false stalls; sustained seek recovery is bounded',()=>{
 let now=0,calls=[];const watch=nativeLoopStall({now:()=>now,recover:x=>calls.push(x.action)});
 for(now=0;now<8000;now+=250)watch.sample({time:0,duration:9,hidden:true});
 for(;now<10000;now+=250)watch.sample({time:0,duration:9,seeking:true});
 assert.equal(calls.length,0);
 for(;now<15000;now+=250)watch.sample({time:0,duration:9,seeking:true});
 assert.deepEqual(calls,['seek','reload']);
});
