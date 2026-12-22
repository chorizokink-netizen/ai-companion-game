import test from 'node:test';
import assert from 'node:assert/strict';
import {MARKO_ENABLED} from '../shared/companions.mjs';
import {enabledCompanionSexes,normalizeShellAvatar,shellAvatar,storedCompanionSex} from './shell-companion.js';
import {callModelPath} from './call-experience.js';
import {portraitKey,portraitSource,storePortrait} from './startup-portrait.js';
import {saveOfflineAvatar} from './pwa.js';

const old={gender:'male',hair:'crop',name:'Марко',outfit:'turtleneck',rocketbox:true};
test('boot reads only known cast and old stored Marko resolves before render',()=>{
 assert.deepEqual(enabledCompanionSexes,MARKO_ENABLED?['female','male']:['female']);
 assert.equal(storedCompanionSex(null),null);
 assert.equal(storedCompanionSex({gender:'__proto__'}),null);
 assert.equal(storedCompanionSex(old),MARKO_ENABLED?'male':'female');
 const launch=shellAvatar(storedCompanionSex(old),'uk',true);
 assert.equal(launch.gender,MARKO_ENABLED?'male':'female');
 assert.equal(launch.name,MARKO_ENABLED?'Марко':'Міра');
 assert.equal(launch.hair,MARKO_ENABLED?'crop':'bob');
 assert.equal(old.gender,'male','boot does not rewrite archived preference');
});
test('a disabled portrait can neither resolve nor be stored as the active poster',t=>{
 const descriptors=Object.getOwnPropertyDescriptors(globalThis);
 t.after(()=>{for(const key of ['localStorage','document'])descriptors[key]?Object.defineProperty(globalThis,key,descriptors[key]):delete globalThis[key];});
 assert.equal(portraitKey(old).split(':')[0],MARKO_ENABLED?'male':'female');
 assert.equal(normalizeShellAvatar(old,'uk').name,MARKO_ENABLED?'Марко':'Міра');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>JSON.stringify({selection:'male:crop:turtleneck:#bd8366:#422921:#8d9474',url:'data:image/webp;base64,ARCHIVED'})}});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{getElementById:()=>({textContent:JSON.stringify({'female-bob':'mira-embedded','male-crop':'marko-embedded'})})}});
 assert.equal(portraitSource(old),MARKO_ENABLED?'data:image/webp;base64,ARCHIVED':'mira-embedded');
 if(!MARKO_ENABLED){
   let attempted=false;
   globalThis.document.createElement=()=>{attempted=true;throw Error('must not capture disabled cast');};
   storePortrait(old,{});
   assert.equal(attempted,false);
 }
});
test('stale service worker updates and 3D load resolve to the enabled model',t=>{
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 t.after(()=>{descriptor?Object.defineProperty(globalThis,'navigator',descriptor):delete globalThis.navigator;});
 const messages=[];
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{serviceWorker:{controller:{
   postMessage:message=>messages.push(message),
 }}}});
 saveOfflineAvatar(old,{warm:true,rocketbox:true});
 assert.deepEqual(messages,[{type:'TYKHO_AVATAR',avatar:MARKO_ENABLED
   ?{gender:'male',hair:'crop',outfit:'turtleneck',rocketbox:true}
   :{gender:'female',hair:'bob',outfit:'sport',rocketbox:true},warm:true}]);
 assert.equal(callModelPath('male',true),MARKO_ENABLED?'avatars/marko-rb.glb':'avatars/mira-rb.glb');
 assert.equal(callModelPath('male',false),MARKO_ENABLED?'avatars/marko.glb':'avatars/mira.glb');
});
