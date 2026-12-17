import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {devices,webkit,expect} from '@playwright/test';
import {lifePhotoAssets} from '../src/call-photo-life.js';
const live=process.env.CALL_PHOTOS_URL;
const url=live||'http://127.0.0.1:4236/ai-companion-game/';
const folder=process.env.CALL_PHOTOS_SHOTS||'status/review/photos-v2';
const quick=process.env.CALL_PHOTOS_QUICK==='1',only=process.env.CALL_PHOTOS_ONLY;
const server=live?null:spawn(process.execPath,['scripts/review-server.mjs'],{env:{...process.env,REVIEW_PORT:'4236',REVIEW_DIST:'dist'},stdio:'inherit'});
await mkdir(folder,{recursive:true});
let browser;
const proof=[];
try{
 if(server)for(let i=0;;i++){
   if(await fetch(url).then(r=>r.ok,()=>false))break;
   if(i>75||server.exitCode!==null)throw Error('Local photo preview unavailable');
   await delay(120);
 }
 browser=await webkit.launch();
 async function session(avatar){
   const page=await browser.newPage({...devices['iPhone 13'],locale:'uk-UA',timezoneId:'UTC',viewport:{width:390,height:844}});
   const errors=[],local=[],external=[];
   page.on('pageerror',error=>errors.push(String(error)));
   page.on('request',req=>{
     if(/wikimedia\.org/u.test(req.url()))external.push(req.url());
     if(req.url().includes('/photos-v2/'))local.push(req.url());
   });
   await page.addInitScript(()=>{Date.prototype.getHours=()=>12});
   await page.goto(url,{waitUntil:'domcontentloaded'});
   const button=name=>page.getByRole('button',{name,exact:true});
   const surface=button('Керування дзвінком'),caption=page.locator('.video-call-caption .sr-call');
   await button('Мені є 18').tap();await button(avatar).tap();
   await expect(page.locator('main[data-call-screen=active] [data-avatar-ready=true] canvas')).toBeVisible({timeout:45000});
   await expect(page.locator('[data-call-handheld=true]')).toBeVisible({timeout:45000});
   const controlTap=async label=>{
     let failure;
     for(let i=0;i<5;i++){
       if(!await button(label).isVisible())await surface.tap();
       try{await button(label).tap({force:true,timeout:1600});return;}catch(error){failure=error;}
     }
     throw failure;
   };
   const text=async line=>{
     await controlTap('Написати повідомлення');
     await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill(line);
     await button('Надіслати повідомлення').tap();
   };
   return {page,button,caption,surface,controlTap,text,errors,local,external};
 }
 async function done(s){expect(s.errors).toEqual([]);await s.page.close();}
 async function assertClean(s){
   await expect(s.button('Скинь фото')).toHaveCount(0);
   await expect(s.page.locator('main[data-call-screen=active] .call-photo-archive-trigger')).toHaveCount(0);
 }
 async function shot(key,avatar,line,label,r){
   const s=await session(avatar);
   try{
     if(r!==undefined)await s.page.evaluate(v=>{Math.random=()=>v},r);
     await s.surface.tap();
     await assertClean(s);
     if(line==='hold'){
       const box=await s.surface.boundingBox(),x=box.x+box.width*.5,y=box.y+box.height*.38;
       await s.page.mouse.move(x,y);await s.page.mouse.down();await delay(740);await s.page.mouse.up();
     }else await s.text(line);
     const peek=s.page.locator('[data-call-photo-peek='+key+']');
     await expect(peek).toBeVisible({timeout:17000});
     if(lifePhotoAssets[key]){
       await expect(peek).toContainText(lifePhotoAssets[key].author);
       expect(s.local.some(u=>u.endsWith('/'+lifePhotoAssets[key].path))).toBeTruthy();
     }
     if(key==='moon')await expect(peek).toContainText('Luc Viatour');
     if(!quick&&key==='cup')await s.page.screenshot({path:folder+'/cup-card.png',scale:'css'});
     await peek.locator('button').tap();
     const full=s.page.locator('[data-photo-full='+key+']'),img=full.locator('img');
     await expect(full).toBeVisible();
     if(key!=='moon')expect(await img.evaluate(i=>[i.naturalWidth,i.naturalHeight])).toEqual([630,840]);
     if(lifePhotoAssets[key]){
       const {license,licenseUrl}=lifePhotoAssets[key];
       await expect(full.getByRole('link',{name:license,exact:true})).toHaveAttribute('href',licenseUrl);
       await expect(full).toContainText('кадровано й тоновано');
     }
     const bytes=await img.evaluate(async i=>(await (await fetch(i.src)).blob()).size);
     await s.page.screenshot({path:folder+'/'+label+'.png',scale:'css'});
     if(key==='selfie'&&label==='mira-selfie-1'){
       const box=await full.boundingBox(),x=box.x+box.width*.50,y=box.y+box.height*.35;
       await s.page.mouse.move(x,y);await s.page.mouse.down();await s.page.mouse.move(x+6,y+105,{steps:5});await s.page.mouse.up();
       await expect(full).not.toBeVisible();
       await s.text('Скинь фото');await expect(s.caption).toContainText('трохи згодом');
       await assertClean(s);
       await s.text('Покажи фото дзвінка');
       await expect(s.page.locator('.call-photo-history img')).toHaveCount(1);
       await s.button('Закрити фото').tap();
       await s.controlTap('Завершити дзвінок');await s.button('Фото дзвінка').tap();
       await expect(s.page.locator('.call-photo-history img')).toHaveCount(1);
     }
     if(key!=='moon')expect(s.external).toEqual([]);
     proof.push({key,avatar,label,bytes,credit:lifePhotoAssets[key]?.license??null});
   }catch(error){
     console.error('photo failure',key,avatar,await s.caption.textContent().catch(()=>null),JSON.stringify({errors:s.errors,local:s.local,external:s.external}));
     throw error;
   }finally{await done(s);}
 }
 if(only==='hold')await shot('selfie','Міра','hold','mira-selfie-2',.30);
 if(!only||only==='selfie'){
   const variants=[['Міра','Скинь фото','mira-selfie-1',.12],['Марко','Покажи','marko-selfie-1',.30]];
   if(!quick)variants.push(['Міра','hold','mira-selfie-2',.30],['Марко','Що робиш?','marko-selfie-2',.88]);
   for(const v of variants)await shot('selfie',...v);
   if(!quick){
     for(const avatar of ['Міра','Марко'])expect(new Set(proof.filter(x=>x.avatar===avatar).map(x=>x.bytes)).size).toBe(2);
   }
 }
 if(!only||only==='life'){
   const objects=quick?[['cup','Покажи чашку'],['dinner','Покажи, що в тебе на вечерю']]:
     [['cup','Покажи чашку'],['book','Покажи книжку'],['guitar','Покажи гітару'],['window','Яка в тебе погода?'],['dinner','Покажи, що в тебе на вечерю']];
   for(const [key,line] of objects)await shot(key,key==='guitar'?'Марко':'Міра',line,key);
 }
 if(!only||only==='commons')await shot('moon','Міра','Покажи фото Місяця','commons-moon');
 console.log(JSON.stringify({profile:'Playwright WebKit iPhone 13',url,proof}));
}finally{await browser?.close();server?.kill()}
