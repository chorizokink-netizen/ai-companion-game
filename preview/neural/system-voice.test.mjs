import test from 'node:test';
import assert from 'node:assert/strict';
import {playSystemVoice,primeSystemVoice} from './system-voice.mjs';
import {mobileWebKit,preferPairedVoice,preferSystemVoice,setQualityVoice} from '../../src/ai/web-voice-preference.mjs';
const mobile={userAgent:'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148'};
const uk={lang:'uk-UA',localService:true};
function host(voices=[]){
 let spoken=[],cancelled=0,start;
 const engine=new EventTarget();
 engine.getVoices=()=>voices;engine.speak=u=>{spoken.push(u);start=u;};
 engine.cancel=()=>cancelled++;
 const h={navigator:mobile,speechSynthesis:engine,SpeechSynthesisUtterance:class{constructor(text){this.text=text;}},get active(){return start},spoken,get cancelled(){return cancelled}};
 return h;
}
test('iPhone and iPad cannot start browser Piper even when the paired high-quality voice is selected',()=>{
 let pref;
 const h={navigator:mobile,localStorage:{getItem:()=>pref,setItem:(_,v)=>{pref=v;}}};
 assert.equal(preferSystemVoice(h),true);assert.equal(preferPairedVoice(h),false);
 setQualityVoice(h,true);assert.equal(preferSystemVoice(h),true);assert.equal(preferPairedVoice(h),true);
 setQualityVoice(h,false);assert.equal(preferSystemVoice(h),true);
 assert.equal(mobileWebKit({userAgent:'Macintosh AppleWebKit/605.1.15',maxTouchPoints:5}),true);
 assert.equal(mobileWebKit({userAgent:'Macintosh AppleWebKit/605.1.15',maxTouchPoints:0}),false);
});
test('native dispatch is synchronous with a compatible local voice, but start is separate',async()=>{
 const h=host([uk]);let starts=0;const p=playSystemVoice({host:h,text:'Привіт!',gender:'male',onStart:()=>starts++});
 assert.equal(h.spoken.length,1);assert.equal(h.active.voice,uk);assert.equal(starts,0);
 h.active.onstart();assert.equal(starts,1);h.active.onend();assert.equal(await p,true);
});
test('empty inventory never calls an unrelated or remote voice',async()=>{
 const h=host([{lang:'en-US',localService:true},{lang:'uk-UA',localService:false}]);
 assert.equal(await playSystemVoice({host:h,text:'Привіт!'}),false);assert.equal(h.spoken.length,0);
});
test('late native voice is accepted once; abort cancels the owned utterance',async()=>{
 const list=[],h=host(list), controller=new AbortController();
 const p=playSystemVoice({host:h,text:'Привіт!',signal:controller.signal});
 list.push(uk);h.speechSynthesis.dispatchEvent(new Event('voiceschanged'));
 h.speechSynthesis.dispatchEvent(new Event('voiceschanged'));assert.equal(h.spoken.length,1);
 controller.abort();assert.equal(await p,false);assert.equal(h.cancelled,1);
});
test('trusted gesture primes the iframe once, does not speak audibly or use a remote voice',()=>{
 const list=[],h=host(list);
 assert.equal(primeSystemVoice({isTrusted:true},h),false);
 list.push(uk);
 assert.equal(primeSystemVoice({isTrusted:false},h),false);
 assert.equal(primeSystemVoice({isTrusted:true},h),true);
 assert.equal(h.active.voice,uk);assert.equal(h.active.volume,0);
 assert.equal(primeSystemVoice({isTrusted:true},h),false);
 assert.equal(h.spoken.length,1);
});
