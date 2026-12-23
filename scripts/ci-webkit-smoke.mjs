import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {dirname} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {devices,expect,webkit} from '@playwright/test';
import {MARKO_ENABLED} from '../shared/companions.mjs';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/';
const screenshot=process.env.REVIEW_SCREENSHOT||'artifacts/iphone13-smoke.png';
const server=process.env.REVIEW_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{stdio:'inherit'});
let browser,page;
try{
 if(server)for(let i=0;;i++){
   if(await fetch(url).then(r=>r.ok,()=>false))break;
   if(i>=80||server.exitCode!==null)throw Error('Production preview failed to start');
   await delay(150);
 }
 browser=await webkit.launch();
 page=await browser.newPage({...devices['iPhone 13'],locale:'uk-UA',timezoneId:'UTC'});
 // This fixture verifies the ordinary greeting and wave, independent of CI run time.
 await page.addInitScript(()=>{Date.prototype.getHours=()=>12});
 const errors=[];
 page.on('pageerror',error=>errors.push(String(error)));
 page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
 const b=name=>page.getByRole('button',{name,exact:true});
 expect((await page.goto(new URL("?video=0",url).href,{waitUntil:'domcontentloaded'}))?.ok()).toBe(true);
 await b('Мені є 18').tap();
 await expect(page.getByRole('heading',{name:'Обери співрозмовника'})).toBeVisible();
 await expect(b('Марко')).toHaveCount(MARKO_ENABLED?1:0);
 await b(MARKO_ENABLED?'Марко':'Міра').tap();
 const active=page.locator('main[data-call-screen=active]');
 await expect(active).toBeVisible({timeout:3000});
 const surface=b('Керування дзвінком');
 await expect(active.locator('h1, time, .video-call-settings-button, .video-call-mode, .video-call-form')).toHaveCount(0);
 await expect(page.locator('.video-call-caption')).toContainText('Привіт!');
 await expect(active).toHaveAttribute('data-call-connection','unset');
 await expect(active.locator('.companion-canvas[data-avatar-ready=true] canvas')).toBeVisible({timeout:20000});
 await mkdir(dirname(screenshot),{recursive:true});
 await page.screenshot({path:screenshot,scale:'css'});
 await surface.tap();
 await b('Написати повідомлення').tap();
 const field=page.getByRole('textbox',{name:'Повідомлення під час дзвінка'});
 await field.fill('Мене звати Олена.');await b('Надіслати повідомлення').tap();
 await expect(page.locator('.video-call-caption')).toContainText(MARKO_ENABLED?'Радий знайомству, Олено!':/Приємно познайомитися, Олено!|Рада знайомству, Олено\./u);
 await b('Написати повідомлення').tap();
 await field.fill('Як мене звати?');await b('Надіслати повідомлення').tap();
 await expect(page.locator('.video-call-caption')).toContainText('Тебе звати Олена.');
 await b('Завершити дзвінок').tap();
 await expect(page.getByRole('heading',{name:'Дзвінок завершено'})).toBeVisible();
 await page.reload({waitUntil:'domcontentloaded'});
 await expect(active).toBeVisible({timeout:3000});
 expect(errors).toEqual([]);
 console.log(`iPhone 13 (${MARKO_ENABLED?'Marko':'Mira'}): age gate, once-only avatar, automatic first greeting, two demo replies, hang-up, direct reload; no JavaScript errors`);
 // Legacy WebGL can expose ASTC without a profile query. This must render
 // the real model rather than showing the static recovery image.
 const legacy=await browser.newPage({...devices['iPhone SE'],locale:'uk-UA',timezoneId:'UTC'});
 try{
  await legacy.addInitScript(()=>{
   Date.prototype.getHours=()=>12;
   window.__legacyAstcRequests=0;
   for(const cls of [window.WebGLRenderingContext,window.WebGL2RenderingContext]){
    const proto=cls?.prototype;
    if(!proto||!Object.hasOwn(proto,'getExtension'))continue;
    const get=proto.getExtension;
    proto.getExtension=function(name){
     if(name.toLowerCase()!=='webgl_compressed_texture_astc')return get.call(this,name);
     window.__legacyAstcRequests++;
     // The actual driver need not expose ASTC in a software CI renderer.
     return {};
    };
   }
  });
  const errors=[];
  legacy.on('pageerror',error=>errors.push(String(error)));
  expect((await legacy.goto(new URL("?video=0",url).href,{waitUntil:'domcontentloaded'}))?.ok()).toBe(true);
  await legacy.getByRole('button',{name:'Мені є 18',exact:true}).tap();
  await legacy.getByRole('button',{name:'Міра',exact:true}).tap();
  await expect(legacy.locator('main[data-call-screen=active] .companion-canvas[data-avatar-ready=true] canvas')).toBeVisible({timeout:20000});
  expect(await legacy.evaluate(()=>window.__legacyAstcRequests)).toBeGreaterThan(0);
  await expect(legacy.getByText('Модель Rocketbox поки недоступна',{exact:true})).toHaveCount(0);
  expect(errors).toEqual([]);
  console.log('iPhone SE: Mira rendered with legacy ASTC capability report');
 }finally{await legacy.close();}

}finally{await browser?.close();server?.kill()}
