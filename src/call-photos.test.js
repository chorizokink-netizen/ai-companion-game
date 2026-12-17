import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Vector3,PerspectiveCamera} from 'three';
import {callPhotoIntent,commonsPhotoUrl,photoEligible,PHOTO_COOLDOWN,PHOTO_PEEK_MS,verifiedCommonsImage} from './call-photos.js';
import {selfieCamera} from './call-photo-still.js';
import {createRoomPhoto} from './call-photo-room.js';

test('photo requests and conversational triggers are conservative',()=>{
 const yes=[
  ['скинь фото','selfie'],['Можеш скинути фото?','selfie'],['Можна показати фото Місяця?','moon'],['Покажи, що в тебе на вечерю','dinner'],['Що робиш?','selfie'],['Покажи своє селфі','selfie'],
  ['покажи чашку','cup'],['покажи книжку','book'],['покажи гітару','guitar'],
  ['Що в тебе на вечерю?','dinner'],['Яка в тебе погода?','window'],['покажи вигляд із вікна','window'],
  ['Покажи фото хмар','cloud'],['Покажи Місяць','moon'],['Покажи фото водоспаду','forest'],
  ['Скинь фото акторки','unsupported'],['show me a selfie','selfie'],['pokaż gitarę','guitar'],
 ];
 for(const [text,key] of yes)assert.equal(callPhotoIntent(text)?.key,key,text);
 for(const text of ['книжка','Я сьогодні пила чай.','Я завтра піду в кіно.','Не скидай фото','Покажи чашку, не фото','Не показуй Місяць','Покажи оголене фото','Скинь фото знаменитості','Без фото, будь ласка','Не хочу готувати.'])
   assert.equal(callPhotoIntent(text),null,text);
});
test('photo cooldown is 150 seconds for automatic and explicit requests, 4.5 second peek',()=>{
 assert.equal(PHOTO_PEEK_MS,4500);
 for(const input of ['скинь фото','Що робиш?']){
  const intent=callPhotoIntent(input);
  assert.equal(photoEligible(intent,-Infinity,false,0),true);
  assert.equal(photoEligible(intent,0,true,PHOTO_COOLDOWN),false);
  assert.equal(photoEligible(intent,0,false,PHOTO_COOLDOWN-1),false);
  assert.equal(photoEligible(intent,0,false,PHOTO_COOLDOWN),true);
 }
 assert.equal(photoEligible(callPhotoIntent('скинь фото президента'),-Infinity,false,0),false);
});
test('Commons is an exact file allowlist; validate hostname, filename, metadata and CC license',()=>{
 const url=new URL(commonsPhotoUrl('moon'));
 assert.equal(url.origin,'https://commons.wikimedia.org');
 assert.equal(url.searchParams.get('origin'),'*');
 assert.equal(url.searchParams.get('titles'),'File:Full Moon Luc Viatour.jpg');
 assert.equal(commonsPhotoUrl('celebrity'),null);assert.equal(commonsPhotoUrl('constructor'),null);
 const field=value=>({value});
 const base={thumburl:'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/dd/Full_Moon_Luc_Viatour.jpg/960px-Full_Moon_Luc_Viatour.jpg?utm_source=abc',
 thumbwidth:640,thumbheight:646,mime:'image/jpeg',extmetadata:{Artist:field('<b>Luc Viatour</b>'),
 LicenseShortName:field('CC BY-SA 3.0'),LicenseUrl:field('http://creativecommons.org/licenses/by-sa/3.0/')}};
 const clean=html=>html.replace(/<[^>]*>/gu,'');
 const data=(info=base,title='File:Full Moon Luc Viatour.jpg')=>({query:{pages:[{ns:6,title,imageinfo:[info]}]}});
 const ok=verifiedCommonsImage('moon',data(),clean);
 assert.equal(ok.author,'Luc Viatour');assert.equal(ok.license,'CC BY-SA 3.0');
 assert(!ok.src.includes('?'));assert.equal(ok.licenseUrl,'https://creativecommons.org/licenses/by-sa/3.0/');
 for(const info of [
  {...base,thumburl:base.thumburl.replace('thumb.wikimedia.org','example.com')},
  {...base,thumburl:base.thumburl.replaceAll('Full_Moon_Luc_Viatour.jpg','Other.jpg')},
  {...base,thumburl:base.thumburl.replace('Full_Moon_Luc_Viatour.jpg','%FF')},
  {...base,mime:'image/svg+xml'},
  {...base,extmetadata:{...base.extmetadata,Artist:field('')}},
  {...base,extmetadata:{...base.extmetadata,LicenseUrl:field('https://creativecommons.org/licenses/by/3.0/')}},
  {...base,extmetadata:{...base.extmetadata,LicenseShortName:field('copyright')}},
 ])assert.equal(verifiedCommonsImage('moon',data(info),clean),null);
 assert.equal(verifiedCommonsImage('moon',data(base,'File:Non-reviewed.jpg'),clean),null);
});
test('photo camera is independent of the live camera and can use the handheld frame contract',()=>{
 const camera=new PerspectiveCamera(35,.46,.05,30);camera.position.set(0,1.58,2.1);
 const focus=new Vector3(0,1.53,1.25);camera.lookAt(focus);
 const before=camera.position.clone();
 const left=selfieCamera(camera,focus,null,true),right=selfieCamera(camera,focus,null,false);
 assert(left.camera.position.x<0&&right.camera.position.x>0);
 assert.equal(left.useLens,true);assert.deepEqual(camera.position,before);
 const handheld=selfieCamera(camera,focus,{camera:right.camera,focus,lensApplied:true});
 assert.notEqual(handheld.camera,right.camera);assert.deepEqual(handheld.camera.position,right.camera.position);assert.equal(handheld.useLens,false);
});
test('each room photo builds real renderable props and can dispose them',()=>{
 for(const id of ['cup','book','guitar','window','dinner']){
   const {scene,camera,dispose}=createRoomPhoto(id,{night:id==='window'});
   let count=0;scene.traverse(o=>{if(o.isMesh)count++});
   assert(count>=8,id);assert(camera.isPerspectiveCamera);dispose();
 }
});
