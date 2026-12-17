import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Vector3,PerspectiveCamera} from 'three';
import {callPhotoIntent,commonsPhotoUrl,photoEligible,PHOTO_COOLDOWN,PHOTO_PEEK_MS,verifiedCommonsImage,wantsPhotoHistory} from './call-photos.js';
import {selfieCamera,selfieLook,selfieLooks} from './call-photo-still.js';
import {lifePhotoAssets} from './call-photo-life.js';
import {readFileSync} from 'node:fs';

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
test('selfie camera has a distinctly elevated 3/4 angle and leaves the video camera untouched',()=>{
 const camera=new PerspectiveCamera(35,.46,.05,30);camera.position.set(0,1.58,2.1);
 const focus=new Vector3(0,1.53,1.25);camera.lookAt(focus);
 const before=camera.position.clone();
 const left=selfieCamera(camera,focus,selfieLooks[0]),right=selfieCamera(camera,focus,selfieLooks[1]);
 assert(left.camera.position.x<-.27&&right.camera.position.x>.27);
 assert(left.camera.position.y>focus.y+.24&&right.camera.position.y>focus.y+.20);
 assert.notEqual(left.camera.fov,camera.fov);
 assert.deepEqual(camera.position,before);
 for(let previous=-1;previous<selfieLooks.length;previous++)for(const r of [0,.24,.50,.75,.999]){
   const next=selfieLook(previous,()=>r);assert.notEqual(next,previous);assert.ok(selfieLooks[next]);
 }
 assert.ok(selfieLooks.some(x=>x.outfit)&&selfieLooks.some(x=>!x.outfit));
});
test('life pictures are five fixed, credited and locally bundled WebP adaptations',()=>{
 for(const [key,phrase] of Object.entries({cup:'Покажи чашку',book:'Що ти читаєш?',guitar:'Покажи гітару',window:'Що за вікном?',dinner:'Покажи, що в тебе на вечерю'})){
   assert.equal(callPhotoIntent(phrase)?.key,key);
   assert.equal(callPhotoIntent(phrase)?.life,true);
   const item=lifePhotoAssets[key];
   assert.ok(item.edited&&item.author);
   assert.match(item.license,/^CC /u.test(item.license)?/^CC BY(?:-SA)? /u:/^CC0 /u);
   assert.equal(new URL(item.source).hostname,'commons.wikimedia.org');
   assert.equal(new URL(item.licenseUrl).hostname,'creativecommons.org');
   const bytes=readFileSync(new URL('../public/'+item.path,import.meta.url));
   assert.equal(bytes.toString('ascii',8,12),'WEBP');assert.ok(bytes.length<100_000);
 }
 assert.equal(commonsPhotoUrl('cup'),null);
 assert.ok(wantsPhotoHistory('Покажи фото дзвінка'));
 assert.ok(!wantsPhotoHistory('Покажи фото'));
});
