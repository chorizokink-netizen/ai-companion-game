/** Browser smoke for the real incoming app route and lazy selected swatch.
 * Standalone iPhone profile uses the same UI path as the installed app. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {chromium,devices,expect} from '@playwright/test';
const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/';
const proxy=process.env.REVIEW_PROXY;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN,args:[...(proxy?['--proxy-server='+proxy]:[]),'--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
try{
 for(const [cast,gender,name,day,label] of [['mira','female','Міра','linen','Світлий в’язаний джемпер'],['marko','male','Марко','check','Фланелевий світшот у клітинку']]){
  {
   const night=false;
   const page=await browser.newPage({...devices['iPhone 13'],locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block',ignoreHTTPSErrors:!!proxy});
   const key=night?'lounge':day, texture=cast+'-'+key+'.webp', faults=[],materials=[];
   page.on('pageerror',e=>faults.push(String(e)));
   page.on('request',req=>{
    const u=new URL(req.url());
    if(u.pathname.includes('/avatars/wardrobe-rb/'))materials.push(u.href);
   });
   await page.addInitScript(({night,gender,day})=>{
    Date.prototype.getHours=()=>night?23:12;
    Object.defineProperty(navigator,'standalone',{get:()=>true});
    localStorage.setItem('tykho:rocketbox-top:'+gender,day);
    localStorage.setItem('tykho:call-output',JSON.stringify({volume:0,muted:true,subtitles:false}));
    // Keep the 1.5 s auto-answer timer out of slow CI/network snapshots.
    const real=window.setTimeout;
    window.setTimeout=function(fn,ms,...a){
     return real.call(window,fn,ms===1500&&document.querySelector('[data-call-screen=incoming]')?12500:ms,...a);
    };
   },{night,gender,day});
   const b=name=>page.getByRole('button',{name,exact:true});
   const nav=await page.goto(url,{waitUntil:'domcontentloaded'});
   assert(nav?.ok());
   await b('Мені є 18').tap();
   await b(name).tap();
   const poster=page.locator('main[data-call-screen=incoming] img.incoming-photo');
   await expect(poster).toHaveAttribute('src',new RegExp('/posters/rocketbox-wardrobe/'+texture.replace('.','\\.')+'(?:\\?v=.*)?$'));
   await expect.poll(()=>poster.evaluate(p=>p.complete&&p.naturalWidth===600),{timeout:10000}).toBe(true);
   assert.deepEqual(materials,[]);
   assert.match(await poster.evaluate(img=>getComputedStyle(img).backgroundImage),new RegExp('/backgrounds/'+cast+'-'+(night?'evening':'day')));
   const posterSrc=await poster.getAttribute('src');
   await b('Відповісти').tap();
   const stage=page.locator('[data-avatar-variant=rb][data-avatar-ready=true]');
   await expect(stage).toHaveAttribute('data-call-top',key,{timeout:65000});
   await expect.poll(()=>stage.locator('canvas').evaluate(c=>c.__callRenderedFrames??0),{timeout:15000}).toBeGreaterThan(2);
   assert.deepEqual(materials.map(href=>new URL(href).pathname.split('/').at(-1)),[texture]);
   for(const [href,asset] of [[materials[0],'avatars/wardrobe-rb/'+texture],
      [posterSrc,'posters/rocketbox-wardrobe/'+texture]]){
    const changed=new URL(href,url),local=await readFile(new URL('../public/'+asset,import.meta.url));
    assert.equal(changed.searchParams.get('v'),digest(local).slice(0,12));
    const reply=await page.request.get(changed.href);
    assert(reply.ok());
    assert.equal(digest(await reply.body()),digest(local));
   }
   await b('Керування дзвінком').tap();
   await b('Одяг').tap();
   await expect(b(label)).toHaveAttribute('aria-pressed','true');
   assert.deepEqual(faults,[]);
   console.log(cast,night?'night':'day',key,'incoming poster and same live avatar; selected swatch only');
   await page.close();
  }
 }
}finally{await browser.close()}
