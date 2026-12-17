import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {devices,webkit,expect} from '@playwright/test';

const live=process.env.CALL_PHOTOS_URL;
const url=live||'http://127.0.0.1:4231/ai-companion-game/';
const folder=process.env.CALL_PHOTOS_SHOTS||'status/review/photos';
const quick=process.env.CALL_PHOTOS_QUICK==='1',only=process.env.CALL_PHOTOS_ONLY,handheld=process.env.CALL_PHOTOS_HANDHELD==='1';
const server=live?null:spawn(process.execPath,['scripts/review-server.mjs'],{env:{...process.env,REVIEW_PORT:'4231',REVIEW_DIST:'dist-call'},stdio:'inherit'});
await mkdir(folder,{recursive:true});
let browser;
const snapshots=[];
try{
 if(server)for(let i=0;;i++){
   if(await fetch(url).then(r=>r.ok,()=>false))break;
   if(i>75||server.exitCode!==null)throw Error('Local photo review unavailable');
   await delay(120);
 }
 browser=await webkit.launch();
 async function session(avatar,hour=12){
  const page=await browser.newPage({...devices['iPhone 13'],locale:'uk-UA',timezoneId:'UTC',viewport:{width:390,height:844}});const errors=[],requests=[],network=[];
  page.on('pageerror',error=>errors.push(String(error)));
  page.on('request',req=>{if(/wikimedia\.org/u.test(req.url()))requests.push(req.url());});
  page.on('response',resp=>{if(/wikimedia\.org/u.test(resp.url()))network.push([resp.status(),resp.url()]);});
  page.on('requestfailed',req=>{if(/wikimedia\.org/u.test(req.url()))network.push([req.failure()?.errorText,req.url()]);});
  await page.addInitScript(hour=>{Date.prototype.getHours=()=>hour},hour);
  await page.goto(url,{waitUntil:'domcontentloaded'});
  const button=name=>page.getByRole('button',{name,exact:true});
  await button('Мені є 18').tap();await button(avatar).tap();
  const surface=button('Керування дзвінком'),caption=page.locator('.video-call-caption .sr-call');
  await expect(page.locator('main[data-call-screen=active] [data-avatar-ready=true] canvas')).toBeVisible({timeout:35000});
  if(handheld)await expect(page.locator('[data-call-handheld=true]')).toBeVisible({timeout:30000});
  const controls=async label=>{if(!await button(label).isVisible())await surface.tap();};
  const controlTap=async label=>{
   let last;for(let i=0;i<5;i++){
     await controls(label);
     try{await button(label).tap({force:true,timeout:1250});return;}catch(e){last=e;}
   }
   throw last;
  };
  const text=async line=>{
   await controlTap('Написати повідомлення');
   await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill(line);
   await button('Надіслати повідомлення').tap();
  };
  return {page,button,caption,controls,controlTap,text,errors,requests,network};
 }
 async function swipe(page,locator){
  const box=await locator.boundingBox();if(!box)throw Error('Full-screen photo missing');
  const x=box.x+box.width*.5,y=box.y+box.height*.35;
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+6,y+110,{steps:5});await page.mouse.up();
 }
 async function done(session){expect(session.errors).toEqual([]);await session.page.close();}
 for(const avatar of ['commons','slow'].includes(only)?[]:['Міра','Марко']){
   const s=await session(avatar,avatar==='Міра'?12:22);
   const tag=avatar==='Міра'?'mira':'marko';
   const page=s.page,peek=page.locator('[data-call-photo-peek=selfie]');
   const voiceCount=await page.evaluate(()=>performance.getEntriesByName('tykho:local-voice-start').length);
   await s.text(avatar==='Міра'?'Скинь фото':'Що робиш?');
   await expect(peek).toBeVisible({timeout:10000});
   expect(await peek.locator('img').evaluate(i=>[i.naturalWidth,i.naturalHeight])).toEqual([630,840]);
   if(!quick){await delay(275);await page.screenshot({path:folder+'/'+tag+'-card.png',scale:'css'});}
   await peek.locator('button').tap();
   const full=page.locator('[data-photo-full=selfie]');await expect(full).toBeVisible();
   await page.screenshot({path:folder+'/'+tag+'-selfie.png',scale:'css'});
   if(tag==='mira'){
     await page.waitForFunction(n=>performance.getEntriesByName('tykho:local-voice-start').length>n,voiceCount,{timeout:16000});
     await expect(s.caption).toContainText('це я зараз');
   }
   await swipe(page,full);await expect(full).not.toBeVisible();
   await s.text('Покажи чашку');await expect(s.caption).toContainText('трохи згодом');
   await expect(page.locator('[data-call-photo-peek]')).toHaveCount(0);
   await s.controlTap('Фото дзвінка');
   await expect(page.locator('.call-photo-history img')).toHaveCount(1);
   await s.button('Закрити фото').tap();
   await s.controlTap('Завершити дзвінок');
   await s.button('Фото дзвінка').tap();await expect(page.locator('.call-photo-history img')).toHaveCount(1);
   await s.button('Закрити фото').tap();await s.button('Подзвонити знову').tap();
   await expect(s.button('Фото дзвінка')).toHaveCount(0);
   expect(s.requests).toEqual([]);snapshots.push({avatar,selfie:true,archive:true,swipe:true,cooldown:true,requests:0});
   await done(s);
 }
 const objects=quick?[['cup','Покажи чашку']]:[['cup','Покажи чашку'],['book','Покажи книжку'],['guitar','Покажи гітару'],['window','Яка в тебе погода?'],['dinner',handheld?'Покажи, що в тебе на вечерю':'Що в тебе на вечерю?']];
 for(const [key,request] of only?[]:objects){
   const s=await session(key==='guitar'?'Марко':'Міра',key==='window'?22:12);
   await s.text(request);
   const card=s.page.locator('[data-call-photo-peek='+key+']');await expect(card).toBeVisible({timeout:10000});
   if(key==='cup'){
     const visibleAt=Date.now();
     await expect(card).not.toBeVisible({timeout:5300});
     const visibleMs=Date.now()-visibleAt;expect(visibleMs).toBeGreaterThanOrEqual(3600);
     await s.controlTap('Фото дзвінка');
     if(!quick)await s.page.screenshot({path:folder+'/archive.png',scale:'css'});
     await s.page.locator('.call-photo-history button').first().tap();
     snapshots.push({key,visibleMs});
   }else await card.locator('button').tap();
   await expect(s.page.locator('[data-photo-full='+key+'] img')).toBeVisible();
   if(!quick)await s.page.screenshot({path:folder+'/'+key+'.png',scale:'css'});
   expect(s.requests).toEqual([]);await done(s);
 }
 if((!quick&&!only)||only==='slow'){
   for(const action of ['interrupt','hangup']){
     const stalled=await session('Міра');
     const page=stalled.page;
     // Unlock audio with a real control gesture and exclude the opening turn.
     await stalled.button('Керування дзвінком').tap();
     await page.waitForFunction(()=>performance.getEntriesByName('tykho:local-voice-start').length>0,{},{timeout:20000});
     const voiceCount=await page.evaluate(()=>performance.getEntriesByName('tykho:local-voice-start').length);
     let release;
     const hold=new Promise(resolve=>{release=resolve});
     await page.route('https://commons.wikimedia.org/w/api.php?**',async route=>{
       await hold;
       await route.abort().catch(()=>{});
     });
     try{
       const requested=page.waitForRequest('https://commons.wikimedia.org/w/api.php?**');
       await stalled.text('Можна показати фото Місяця?');await requested;
       await expect(stalled.caption).toContainText('Зараз покажу фото');
       await page.waitForFunction(n=>performance.getEntriesByName('tykho:local-voice-start').slice(n).some(m=>m.detail?.source==='bundled'),voiceCount,{timeout:5000});
       await expect(page.locator('[data-call-photo-peek]')).toHaveCount(0);
       if(action==='interrupt'){
         await stalled.text('Можеш скинути фото?');
         await expect(page.locator('[data-call-photo-peek=selfie]')).toBeVisible({timeout:4200});
       }else{
         await stalled.controlTap('Завершити дзвінок');
         await expect(stalled.button('Подзвонити знову')).toBeVisible();
         await expect(stalled.button('Фото дзвінка')).toHaveCount(0);
       }
       release();await delay(200);
       await expect(page.locator('[data-call-photo-peek=moon]')).toHaveCount(0);
       await expect(stalled.caption.filter({hasText:'Фото зараз не відкрилося'})).toHaveCount(0);
       snapshots.push({action,voiceBeforeImage:true,noLatePhoto:true});
     }finally{release();await done(stalled);}
   }
 }
 if(!['selfies','slow'].includes(only)){
 const internet=await session('Міра');
 await internet.text('Покажи фото Місяця');
 const card=internet.page.locator('[data-call-photo-peek=moon]');
 try{await expect(card).toBeVisible({timeout:13500});}catch(error){
   console.error(JSON.stringify({caption:await internet.caption.textContent().catch(()=>null),network:internet.network,errors:internet.errors}));throw error;
 }
 await expect(card).toContainText('Luc Viatour');
 await card.locator('button').tap();
 const full=internet.page.locator('[data-photo-full=moon]');
 await expect(full.getByRole('link',{name:'CC BY-SA 3.0',exact:true})).toHaveAttribute('href','https://creativecommons.org/licenses/by-sa/3.0/');
 expect(internet.requests.some(url=>new URL(url).searchParams.get('titles')==='File:Full Moon Luc Viatour.jpg')).toBeTruthy();
 expect(internet.requests.every(u=>!u.includes('utm_source'))).toBeTruthy();
 if(!quick)await internet.page.screenshot({path:folder+'/commons-moon.png',scale:'css'});
 await done(internet);
 }
 console.log(JSON.stringify({profile:'Playwright WebKit iPhone 13',url,commons:!['selfies','slow'].includes(only),handheld,snapshots}));
}finally{await browser?.close();server?.kill()}
