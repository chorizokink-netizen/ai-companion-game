import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {devices,webkit,expect} from '@playwright/test';
import sharp from 'sharp';

const source=process.env.QA_URL||'http://127.0.0.1:4304/ai-companion-game/';
const out=process.env.QA_OUTPUT||'status/review/night';
const browser=await webkit.launch(process.env.QA_PROXY?{proxy:{server:process.env.QA_PROXY}}:{});
const scenarios=[
 ['female','Міра','2026-12-17T21:15:00Z','kitchen','mira-kitchen-evening','mira-2215'],
 ['male','Марко','2026-12-18T04:45:00Z','loggia','marko-loggia-evening','marko-0545'],
 ['female','Міра','2026-12-17T20:59:00Z','kitchen','mira-kitchen-evening',null],
 ['male','Марко','2026-12-18T05:00:00Z','loggia','marko-loggia-evening',null],
];
try{
 await mkdir(out,{recursive:true});
 for(const [gender,cast,time,room,backdrop,shot] of scenarios){
   const ctx=await browser.newContext({...devices['iPhone 13'],viewport:{width:390,height:844},screen:{width:390,height:844},timezoneId:'Europe/Warsaw',locale:'uk-UA'});
   const page=await ctx.newPage(),errors=[];
   page.on('pageerror',err=>errors.push(String(err)));
   await page.clock.setFixedTime(new Date(time));
   await ctx.addInitScript(({gender,room})=>{
     localStorage.setItem('tykho:call-room:'+gender,room);
     window.qaSpoken=[];
     Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text}}});
     Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
       resume(){},cancel(){},getVoices(){return [{lang:'uk-UA'}]},
       speak(s){if(s.volume!==0){window.qaSpoken.push({text:s.text,volume:s.volume,rate:s.rate});s.onstart?.();setTimeout(()=>s.onend?.(),40)}}
     }});
   },{gender,room});
   assert.ok((await page.goto(source,{waitUntil:'domcontentloaded'}))?.ok());
   const button=name=>page.getByRole('button',{name,exact:true});
   await button('Мені є 18').tap();
   await button(cast).tap();
   const main=page.locator('main[data-call-screen=active]');
   await expect(main).toHaveAttribute('data-call-light',shot?'night':'normal',{timeout:20000});
   await expect(main.locator('.video-call-caption')).toContainText(shot?'Не спиться?':'Привіт!',{timeout:20000});
   // The ordinary launch can show a silent greeting until the caller enables audio.
   const surface=button('Керування дзвінком');
   if(!(await page.evaluate(()=>window.qaSpoken.length)))await surface.tap();
   await expect.poll(()=>page.evaluate(()=>window.qaSpoken[0]??null),{timeout:20000}).toMatchObject({
     volume:shot ? .8 : 1,rate:shot ? .81 : .9,text:expect.stringMatching(shot?/^Не спиться\?/u:/^Привіт!/u),
   });
   const canvas=main.locator(`[data-call-backdrop="${backdrop}"][data-avatar-ready=true] canvas`);
   await expect(canvas).toBeVisible({timeout:60000});
   if(await button('Кімната').isVisible())await page.keyboard.press('Escape');
   if(shot){
     await page.waitForTimeout(1100);
     assert.equal(await page.evaluate(()=>performance.getEntriesByName('tykho:wave-hand-visible').length),0);
     const image=sharp(await page.screenshot({scale:'css'}));
     const {width,height}=await image.metadata();
     assert.deepEqual([width,height],[390,844]);
     await image.webp({quality:94}).toFile(out+'/'+shot+'.webp');
     const roomImage=main.locator('.talking-head-room');
     await expect(roomImage).toHaveCSS('filter','brightness(0.86)');
     await button('Керування дзвінком').tap();
     await button('Написати повідомлення').tap();
     await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill('Я люблю джаз');
     await button('Надіслати повідомлення').tap();
     await expect.poll(()=>page.evaluate(()=>window.qaSpoken.length),{timeout:20000}).toBeGreaterThan(1);
     const reply=await page.evaluate(()=>window.qaSpoken.at(-1));
     assert.equal(reply.volume,.8);assert.equal(reply.rate,.81);
     assert.ok(reply.text.length>8&&!reply.text.startsWith('Не спиться?'));
   }
   assert.deepEqual(errors,[]);
   console.log(cast,time,shot?'night':'normal',await page.evaluate(()=>window.qaSpoken));
   await ctx.close();
 }
}finally{await browser.close();}
