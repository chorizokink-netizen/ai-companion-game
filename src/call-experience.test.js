import test from 'node:test';
import assert from 'node:assert/strict';
import {callOptions,rocketboxPath,readCallOutput,saveCallOutput,captionsOn,captionWindow,wordOffsets,callDuration,callFarewell,farewellTopic} from './call-experience.js';
test('Ukrainian and Rocketbox by default, legacy models only through avatar=old',()=>{
 for(const qs of ['', '?lang=uk', '?lang=de'])assert.equal(callOptions(qs).language,'uk');
 assert.equal(callOptions('?lang=pl').language,'pl');
 assert.deepEqual(callOptions('?lang=en&avatar=rb'),{language:'en',rocketbox:true});
 assert.equal(callOptions('').rocketbox,true);
 assert.equal(callOptions('?avatar=unknown').rocketbox,true);
 assert.equal(callOptions('?avatar=old').rocketbox,false);
 assert.equal(rocketboxPath('female'),'avatars/mira-rb.glb');
 assert.equal(rocketboxPath('male'),'avatars/marko-rb.glb');
});
test('captions default on and ignore a stored off preference while muted',()=>{
 let data;const storage={getItem:()=>data,setItem:(_,s)=>{data=s}};
 assert.deepEqual(readCallOutput(storage),{volume:100,muted:false,subtitles:true});
 saveCallOutput(storage,{volume:40,muted:true,subtitles:false});
 assert.deepEqual(readCallOutput(storage),{volume:40,muted:true,subtitles:false});
 assert.equal(captionsOn(readCallOutput(storage)),true);
 assert.equal(captionsOn({volume:40,muted:false,subtitles:false}),false);
 assert.equal(captionsOn({volume:0,muted:false,subtitles:false}),true);
});
test('caption window rolls forward without splitting source words',()=>{
 assert.deepEqual(wordOffsets('Привіт! Як ти?'),[0,8,11]);
 assert.equal(captionWindow('один два три чотири',3,2),'два три');
 assert.equal(captionWindow('один два',1),'один');
});
test('duration and contextual farewell contain no raw transcript',()=>{
 assert.equal(callDuration(65022),'01:05');
 assert.equal(callDuration(-1),'00:00');
 assert.equal(callFarewell('uk','female',farewellTopic('Завтра у мене співбесіда в компанії')),'Удачі завтра на співбесіді!');
 assert.equal(callFarewell('uk','male',farewellTopic('Зустрінуся з Олею')),'Ще почуємось, бережи себе.');
});
