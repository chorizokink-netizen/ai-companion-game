import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isNightCall,nightVoice,nightOpening} from './night-call.js';
import {callBackdrop,callRoomLighting} from './call-backdrop.js';
import profiles from '../public/backgrounds/lighting.json' with {type:'json'};

test('night covers exactly 22:00 through 05:59 local time and uses evening rooms',()=>{
 const hours=Array.from({length:24},(_,i)=>i);
 assert.deepEqual(hours.filter(isNightCall),[0,1,2,3,4,5,22,23]);
 for(const hour of hours.filter(isNightCall)){
   for(const [gender,room] of [['female','kitchen'],['male','loggia']]){
     const backdrop=callBackdrop(gender,hour,room);
     assert.equal(backdrop.variant,'evening');
     const ordinary=callRoomLighting(backdrop.id,profiles);
     const quiet=callRoomLighting(backdrop.id,profiles,true);
     assert.ok(quiet.exposure<ordinary.exposure);
     assert.ok(quiet.lighting.lightDirectIntensity<ordinary.lighting.lightDirectIntensity);
   }
 }
});
test('night greeting keeps introductions and remembered names',()=>{
 assert.equal(nightOpening('Привіт! Як до тебе звертатися?','uk'),'Не спиться? Як до тебе звертатися?');
 assert.equal(nightOpening('Привіт, Олена! Як день?','uk'),'Не спиться, Олена? Як день?');
 assert.equal(nightOpening('Hello! How are you?','en'),'Still awake? How are you?');
 assert.deepEqual(nightVoice,{volume:.8,rateScale:.9});
});
