import test from 'node:test';
import assert from 'node:assert/strict';
import {incomingDelayMs,isIPhoneHomeScreen,startIncomingRing} from './incoming-call.js';

test('only an iPhone home-screen app opts into the 1.5 s incoming call',()=>{
 const make=(userAgent,standalone,matches)=>({navigator:{userAgent,standalone},matchMedia:()=>({matches})});
 assert.equal(incomingDelayMs,1500);
 assert.equal(isIPhoneHomeScreen(make('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0)',true,false)),true);
 assert.equal(isIPhoneHomeScreen(make('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0)',false,true)),true);
 assert.equal(isIPhoneHomeScreen(make('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0)',false,false)),false);
 assert.equal(isIPhoneHomeScreen(make('Linux; Android',false,true)),false);
 assert.equal(isIPhoneHomeScreen(make('Mozilla/5.0 (iPad)',true,true)),false);
});
function mockAudio(state='running'){
 const nodes=[];
 let resume;
 class AudioContext{
   constructor(){this.state=state;this.currentTime=1;this.destination={}}
   resume(){return new Promise(resolve=>{resume=()=>{this.state='running';resolve()}})}
   createOscillator(){
     const node={starts:[],stops:[],frequency:{setValueAtTime(hz){node.hz=hz}},connect(){},disconnect(){node.disconnected=true},
       start(at){node.starts.push(at)},stop(at){node.stops.push(at)}};
     nodes.push(node);return node;
   }
   createGain(){return {gain:{setValueAtTime(){},linearRampToValueAtTime(v){nodes.at(-1).peak=v},exponentialRampToValueAtTime(){}},connect(){},disconnect(){}}}
 }
 return {host:{AudioContext},nodes,allow:()=>resume()};
}
test('ring is original, quiet, finite, and stops immediately on answering',()=>{
 const {host,nodes}=mockAudio();
 const end=startIncomingRing(host);
 assert.deepEqual(nodes.map(n=>n.hz),[510,680,510,680]);
 assert.ok(nodes.every(n=>n.peak<.05&&n.starts[0]>1&&n.stops[0]<2.5));
 end();
 assert.ok(nodes.every(n=>n.stops.length===2&&n.disconnected));
});
test('a late audio permission never plays a ring that already ended',async()=>{
 const {host,nodes,allow}=mockAudio('suspended');
 const end=startIncomingRing(host);
 end();allow();await Promise.resolve();
 assert.equal(nodes.length,0);
 assert.doesNotThrow(()=>startIncomingRing({})());
});
