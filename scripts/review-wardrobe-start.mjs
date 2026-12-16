import assert from 'node:assert/strict';
import {webkit,devices,expect} from '@playwright/test';

const browser=await webkit.launch(), url=process.env.REVIEW_URL||'http://127.0.0.1:4213/';
const examples=[
 ['female','plaid','low-ponytail','mira-plaid-low-ponytail.webp'],
 ['male','turtleneck','side-sweep','marko-turtleneck-side-sweep.webp'],
 ['female','tee','shoulder-waves',null],
];
try{
 for(const [gender,top,hair,asset] of examples){
   const page=await browser.newPage({...devices['iPhone 13'], locale:'uk-UA',serviceWorkers:'block',reducedMotion:'no-preference'});
   const errors=[];
   page.on('pageerror',error=>errors.push(String(error)));
   await page.addInitScript(({gender,top,hair})=>{
     localStorage.setItem('tykho:age','true');
     localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
     localStorage.setItem('tykho:call-top:'+gender,top);
     localStorage.setItem('tykho:call-hair:'+gender,hair);
   },{gender,top,hair});
   let unblock;
   const hold=new Promise(resolve=>{unblock=resolve});
   // Keep the entry shell visible long enough to inspect its real image.
   await page.route(/\/assets\/main-[^/]+\.js$/,async route=>{await hold;await route.continue()});
   await page.goto(url,{waitUntil:'domcontentloaded'});
   const boot=page.locator('#entry-portrait');
   await expect(boot).toHaveAttribute('data-poster-kind',asset?'wardrobe':'base');
   await boot.evaluate(img=>img.decode());
   const src=await boot.getAttribute('src');
   if(asset)assert.ok(src.includes(asset+'?v='));
   else assert.ok(src.startsWith('data:image/'));
   unblock();
   const poster=page.locator('.call-portrait-fade');
   await expect(poster).toHaveAttribute('src',src,{timeout:20000}).catch(async error=>{console.error(await page.locator('body').innerText(),errors);throw error});
   const full=page.locator('[data-call-scene=true]');
   await expect(poster).toHaveAttribute('data-poster-visible','false',{timeout:20000});
   await expect(full).toHaveAttribute('data-call-top',top);
   await expect(full).toHaveAttribute('data-call-hair',hair);
   await expect(poster).toHaveCSS('transition-duration','0.24s');
   await expect(poster).toHaveCSS('opacity','0');
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({gender,top,hair,poster:asset??'base',sameAcrossShellAndReact:true,fadeMs:240}));
   await page.close();
 }
}finally{await browser.close()}
