/** Production entry smoke: no idle payload before consent or for reduced motion. */
import assert from 'node:assert/strict';
import {chromium,devices,expect,webkit} from '@playwright/test';
const url=process.env.REVIEW_URL||'http://127.0.0.1:4197/ai-companion-game/';
const useWebKit=process.env.REVIEW_ENGINE==='webkit';
const launch=useWebKit?webkit:chromium;
const browser=await launch.launch(useWebKit?{}:{args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const result={browser:useWebKit?'WebKit':'Chromium',checks:[]};
try{
 for(const reducedMotion of ['no-preference','reduce']){
   const page=await browser.newPage({...devices['iPhone 13'],locale:'uk-UA',serviceWorkers:'block',reducedMotion});
   const errors=[],requests=[];
   page.on('pageerror',error=>errors.push(String(error)));
   page.on('request',req=>{if(new URL(req.url()).pathname.includes('/anims/'))requests.push(req.url());});
   try{
     await page.goto(url,{waitUntil:'domcontentloaded'});
     await expect(page.getByRole('button',{name:'Мені є 18',exact:true})).toBeEnabled();
     assert.equal(requests.length,0);
     await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
     await expect(page.getByRole('button',{name:'Міра',exact:true})).toBeVisible();
     assert.equal(requests.length,0);
     await page.getByRole('button',{name:'Міра',exact:true}).tap();
     await expect(page.locator('[data-avatar-ready="true"] canvas')).toBeVisible({timeout:45000});
     if(reducedMotion==='reduce'){
       await page.waitForTimeout(6500);
       assert.equal(requests.length,0);
     }else{
       await expect.poll(()=>requests[0],{timeout:45000}).toMatch(/\/anims\/idle-breath-shift\.glb\?v=[0-9a-f]{12}$/);
       assert.equal(requests.filter(path=>path.includes('breath-shift')).length,1);
     }
     assert.deepEqual(errors,[]);
     result.checks.push({reducedMotion,assetRequests:requests.map(url=>new URL(url).pathname.split('/').at(-1)),pageErrors:errors});
   }finally{await page.close();}
 }
 console.log(JSON.stringify(result,null,2));
}finally{await browser.close()}
