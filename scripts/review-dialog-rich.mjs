import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {devices,expect,webkit} from '@playwright/test';

const live=process.env.DIALOG_RICH_URL;
const url=live||'http://127.0.0.1:4221/ai-companion-game/';
const server=live?null:spawn(process.execPath,['scripts/review-server.mjs'],{
 env:{...process.env,REVIEW_PORT:'4221',REVIEW_DIST:'dist-call'},stdio:'inherit',
});
let browser;
try{
 if(server)for(let i=0;;i++){
   if(await fetch(url).then(r=>r.ok,()=>false))break;
   if(i>75||server.exitCode!==null)throw Error('Local rich dialogue review unavailable');
   await delay(120);
 }
 browser=await webkit.launch();
 // This suite asserts real Piper chunk styles; retain the compact layout,
 // but run with desktop WebKit where local Piper is supported.
 const page=await browser.newPage({...devices['Desktop Safari'],viewport:{width:390,height:844},locale:'uk-UA',timezoneId:'UTC'});
 const failures=[],model=[];
 page.on('pageerror',err=>failures.push(String(err)));
 page.on('request',req=>{if(/huggingface\.co|call-brain-local\.worker|\.gguf(?:$|[?])/u.test(req.url()))model.push(req.url());});
 await page.addInitScript(()=>{Date.prototype.getHours=()=>12});
 await page.goto(new URL('?video=0',url).href,{waitUntil:'domcontentloaded'});
 const button=name=>page.getByRole('button',{name,exact:true});
 await button('Мені є 18').click();await button('Міра').click();
 const active=page.locator('main[data-call-screen=active]');
 const face=active.locator('[data-head-mood]');
 const caption=active.locator('.video-call-caption');
 const surface=button('Керування дзвінком');
 await expect(active).toHaveAttribute('data-call-connection','unset');
 await expect(active.locator('[data-avatar-ready=true] canvas')).toBeVisible({timeout:35000});
 await surface.click();  // Trusted gesture unlocks real audio, not a speech stub.
 await page.waitForFunction(()=>performance.getEntriesByName('tykho:local-voice-start').length>0,undefined,{timeout:20000});
 const submit=async(line,mood,style,kind)=>{
   if(!await button('Написати повідомлення').isVisible())await surface.click();
   await button('Написати повідомлення').click();
   await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill(line);
   const started=await page.evaluate(()=>performance.now());
   await button('Надіслати повідомлення').click();
   await expect(caption).not.toBeEmpty();
   if(mood){
     await expect(face).toHaveAttribute('data-head-mood',mood);
     await page.waitForFunction(({started,style})=>performance.getEntriesByName('tykho:local-voice-chunk')
      .some(e=>e.startTime>=started&&e.detail.style===style),{started,style},{timeout:25000});
     if(!live)await page.waitForFunction(kind=>
      document.querySelector('[data-call-scene=true] canvas')?.__callFaceLife?.expression?.kind===kind,kind,{timeout:3500});
   }
   return caption.innerText();
 };
 const sad1=await submit('Мені дуже самотньо сьогодні.','sad','sad','empathy');
 const sad2=await submit('Мені дуже самотньо сьогодні.','sad','sad','empathy');
 expect(sad2).not.toBe(sad1);
 await submit('Ура, я щаслива!','happy','happy','joy');
 await submit('Мою кішку звати Луна.');
 await submit('Мій велосипед зелений.');
 expect(await submit('Нагадай, як звати мою кішку?')).toContain('Луна');
 expect(await submit('Якого кольору мій велосипед?')).toContain('зелений');
 expect(await page.evaluate(()=>localStorage.getItem('tykho:local-brain-facts-v1'))).toBeNull();
 expect(model).toEqual([]);expect(failures).toEqual([]);
 console.log(JSON.stringify({profile:'Playwright Desktop Safari WebKit at 390×844',url,voice:['sad','happy'],face:live?'production mood':'Rocketbox empathy and joy morphs',unique:true,memory:['Луна','зелений'],modelRequests:model.length,errors:failures}));
}finally{await browser?.close();server?.kill()}
