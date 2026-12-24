import {chromium,devices,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const url=process.env.MIRA_VARIETY_URL||'http://127.0.0.1:4301/ai-companion-game/';
const out=resolve(process.env.MIRA_VARIETY_REVIEW||'status/review/mira-2-conversation');
if(!url.startsWith('http://127.0.0.1:'))throw Error('Use an isolated local production build for the voice failure fixture');
const browser=await chromium.launch({executablePath:process.env.MIRA_CALL_CHROMIUM||undefined,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
await mkdir(out,{recursive:true});
try {
 const context=await browser.newContext({...devices['iPhone 13'],locale:'uk-UA',serviceWorkers:'block'});
 const failures=[];
 await context.route('**/video-mode/voice/**',route=>{failures.push(new URL(route.request().url()).pathname);return route.fulfill({status:503,body:'isolated voice outage fixture'});});
 await context.addInitScript(()=>{
  Date.prototype.getHours=()=>12;
  if(!location.pathname.includes('/video-mode/')){
    localStorage.setItem('tykho:call-output',JSON.stringify({volume:100,muted:false,subtitles:false}));return;
  }
  class Mic{start(){window.testRecognizer=this;queueMicrotask(()=>this.onstart?.())}abort(){}}
  Object.defineProperty(window,'SpeechRecognition',{value:Mic});Object.defineProperty(window,'webkitSpeechRecognition',{value:Mic});
 });
 const page=await context.newPage(),errors=[];page.on('pageerror',err=>errors.push(err.message));
 await page.goto(url);await page.locator('#entry-yes').tap();await page.locator('[data-persona=female]').tap();
 const f=page.frameLocator('iframe[data-call-video-frame]'),call=f.locator('#call'),caption=f.locator('#caption');
 await expect(call).toHaveAttribute('data-portrait','mira-2');await f.getByRole('button',{name:'Відповісти'}).tap();await expect(call).toHaveAttribute('data-audio','playing',{timeout:30000});await expect(call).toHaveAttribute('data-audio','idle',{timeout:30000});
 await expect(caption).toBeHidden();await page.waitForTimeout(600);
 // Keep the already initialized compact video decoder (headless Chromium lacks native H.264),
 // then select the desktop/non-system voice policy for this isolated failure test.
 await f.locator('body').evaluate(()=>{Object.defineProperty(navigator,'userAgent',{configurable:true,value:'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36'});const result=Object.assign([{transcript:'Ти ШІ?'}],{isFinal:true});window.testRecognizer.onresult({resultIndex:0,results:[result]})});
 await expect(call).toHaveAttribute('data-reply','piper',{timeout:12000});
 await expect(caption).toHaveText(/Я ШІ-співрозмовниця/,{timeout:15000});await expect(caption).toBeVisible();await expect(call).toHaveAttribute('data-audio','idle');await expect(call).toHaveAttribute('data-clip','listen',{timeout:7000});
 expect(failures.length).toBeGreaterThan(0);expect(errors).toEqual([]);
 const receipt={fixture:'Compact media initialized; desktop voice policy simulated after greeting; 503 only on local Piper assets',subtitlesPreference:false,captionForced:true,caption:await caption.textContent(),voiceAssetFailures:failures.length,returnedToListen:true,errors};console.log(JSON.stringify(receipt));await writeFile(resolve(out,'voice-failure.json'),JSON.stringify(receipt,null,2)+'\n');await context.close();
}finally{await browser.close()}
