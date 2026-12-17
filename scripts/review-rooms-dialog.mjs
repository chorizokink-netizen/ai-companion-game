/** Check an uninterrupted local text conversation across room switch and restart. */
import assert from 'node:assert/strict';
import {devices,expect,webkit} from '@playwright/test';
import {callBackdrop} from '../src/call-backdrop.js';
import {callPosterPath} from '../src/call-poster.js';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4197/ai-companion-game/';
const browser=await webkit.launch();
try {
 for(const [gender,room,label] of [['female','kitchen','Кухня'],['male','loggia','Лоджія']]){
  const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:3,timezoneId:'UTC',locale:'uk-UA',serviceWorkers:'block'});
  const api=[],errors=[];
  page.on('pageerror',error=>errors.push(String(error)));
  page.on('request',req=>{if(/\/api\//.test(new URL(req.url()).pathname))api.push(req.url())});
  await page.clock.setFixedTime(new Date('2026-12-16T19:00:00Z'));
  await page.addInitScript(gender=>{
   localStorage.setItem('tykho:age','true');
   localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
   window.__portraitProfileSettings={ratio:1.25,fixed:true,roomProbe:true};
   // This is a typed-dialogue test, not a system voice test.
   Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text}}});
   Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
    resume(){},getVoices(){return [{lang:'uk-UA'}]},cancel(){},
    speak(item){if(item.volume!==0)queueMicrotask(()=>{item.onstart?.();item.onend?.()})}
   }});
  },gender);
  const scene=id=>page.locator(`[data-call-backdrop="${id}"][data-avatar-ready="true"]`);
  const button=name=>page.getByRole('button',{name,exact:true});
  const caption=page.locator('.local-dialog-caption');
  const surface=button('Керування дзвінком'), write=button('Написати повідомлення');
  const before=callBackdrop(gender,19).id, after=callBackdrop(gender,19,room).id;
  async function type(text){
   if(!await write.isVisible())await surface.press('Enter');
   await write.press('Enter');
   await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill(text);
   await button('Надіслати повідомлення').press('Enter');
  }
  await page.goto(url,{waitUntil:'domcontentloaded'});
  const canvas=scene(before).locator('canvas');
  await expect(canvas).toBeVisible({timeout:45000});
  const original=await canvas.elementHandle();
  await type('Мене звати Олена');
  await expect(caption).toContainText('Олена');
  const reply=await caption.innerText();
  await button('Кімната').press('Enter');
  const picker=page.getByRole('group',{name:'Кімната'});
  await expect(picker).toBeVisible();
  const captionBox=await caption.boundingBox(), menuBox=await page.locator('#clean-call-controls').boundingBox();
  assert.ok(captionBox.y+captionBox.height<=menuBox.y,'caption overlaps room controls while open');
  await button(label).press('Enter');
  await expect(scene(after).locator('canvas')).toBeVisible({timeout:30000});
  assert.equal(await scene(after).locator('canvas').evaluate((node,initial)=>node===initial,original),true);
  await expect(caption).toHaveText(reply);
  await type('Як мене звати?');
  await expect(caption).toHaveText('Тебе звати Олена.');
  const poster=callPosterPath(gender,'tee',null,19,room);
  let release;
  const gate=new Promise(resolve=>{release=resolve});
  const glb=new RegExp('/avatars/'+(gender==='female'?'mira':'marko')+'\\.glb(?:\\?.*)?$');
  await page.route(glb,async route=>{await gate;await route.continue()});
  try {
   await page.reload({waitUntil:'domcontentloaded'});
   const splash=page.locator('img.call-portrait:visible');
   await expect(splash.first()).toHaveAttribute('src',new RegExp(poster.split('/').pop().replace('.webp','\\.webp')+'(?:\\?.*)?$'));
  } finally {release()}
  await expect(scene(after).locator('canvas')).toBeVisible({timeout:45000});
  await expect(page.locator('.video-call-caption')).toContainText('Олена');
  assert.deepEqual(errors,[]);
  assert.deepEqual(api,[]);
  console.log(`${gender}: local caption, continued call, selected room and restart poster verified`);
  await page.close();
 }
} finally {await browser.close()}
