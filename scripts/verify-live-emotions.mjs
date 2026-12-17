/** Check the public build: actual Rocketbox draw and a dynamic Piper reply for both casts. */
import assert from 'node:assert/strict';
import {chromium,devices,expect} from '@playwright/test';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const url=process.env.REVIEW_URL||'https://chorizokink-netizen.github.io/ai-companion-game/';
try{
 for(const [cast,gender] of [['mira','female'],['marko','male']]){
  const page=await browser.newPage({...devices['iPhone 13'],locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
  const faults=[];page.on('pageerror',e=>faults.push(String(e)));
  const b=name=>page.getByRole('button',{name,exact:true});
  await page.addInitScript(()=>{Date.prototype.getHours=()=>12});
  assert((await page.goto(url,{waitUntil:'domcontentloaded'}))?.ok());
  await b('Мені є 18').tap();
  await page.locator('[data-persona="'+gender+'"]').tap();
  const canvas=page.locator('[data-avatar-variant=rb][data-avatar-ready=true] canvas');
  await expect(canvas).toBeVisible({timeout:60000});
  await expect.poll(()=>canvas.evaluate(c=>c.__callRenderedFrames??0),{timeout:30000}).toBeGreaterThan(5);
  await b('Керування дзвінком').tap();
  const marks=()=>page.evaluate(()=>performance.getEntriesByName('tykho:local-voice-start').map(e=>e.detail));
  await expect.poll(async()=> (await marks())[0]?.source,{timeout:35000}).toBe('bundled');
  await page.waitForTimeout(4600);
  if(!await page.locator('#clean-call-controls').isVisible())await b('Керування дзвінком').tap();
  await b('Написати повідомлення').tap();
  const field=page.getByRole('textbox',{name:'Повідомлення під час дзвінка'});
  await field.fill('Ура, я нарешті виграв конкурс!');
  await b('Надіслати повідомлення').tap();
  await expect.poll(async()=> (await marks()).slice(1).some(m=>m.source==='piper'),{timeout:55000}).toBe(true);
  assert.deepEqual(faults,[]);
  console.log(cast,'Rocketbox drawn; local Piper reply started',await canvas.evaluate(c=>c.__callRenderedFrames));
  await page.close();
 }
}finally{await browser.close()}
