import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium,devices,expect,webkit} from '@playwright/test';
import {callLifeLines} from '../shared/fixtures/call-life.mjs';
import {stubLocalPiper} from './stub-local-piper.mjs';

const engine=process.env.CALL_ENGINE==='chromium'?'chromium':'webkit';
const site=process.env.CALL_LIFE_URL||'http://127.0.0.1:4189/ai-companion-game/';
const shots=process.env.CALL_LIFE_SHOTS||'artifacts/call-life';
const server=process.env.CALL_LIFE_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{
  env:{...process.env,REVIEW_PORT:'4189',REVIEW_DIST:'dist-call'},stdio:'inherit',
});
let browser;
try{
  if(server)for(let attempt=0;;attempt++){
    if(await fetch(site).then(r=>r.ok,()=>false))break;
    if(attempt>60||server.exitCode!==null)throw Error('Call life review unavailable');
    await delay(150);
  }
  await mkdir(shots,{recursive:true});
  browser=engine==='chromium'?await chromium.launch({args:['--enable-unsafe-swiftshader']}):await webkit.launch();
  const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
  // Keep the 425 ms mock speech clock deterministic for idle/motion
  // assertions; the real WASM audio and its timing have their own test.
  await stubLocalPiper(page,site);
  // This fixture verifies the ordinary greeting and unobstructed face, independent of CI run time.
  await page.addInitScript(()=>{Date.prototype.getHours=()=>12});
  const errors=[];
  page.on('pageerror',error=>errors.push(String(error)));
  await page.addInitScript(()=>{
    window.callLifeSpeech=[];
    class Recognition{
      constructor(){window.callLifeMic=this}
      start(){this.onstart?.()}
      abort(){}
    }
    Object.defineProperty(window,'webkitSpeechRecognition',{configurable:true,value:Recognition});
    Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class {constructor(text){this.text=text}}});
    let current,job;
    Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
      resume(){},getVoices(){return [{lang:'uk-UA'}]},
      cancel(){current=null;clearTimeout(job)},
      speak(utterance){if(utterance.volume===0)return;
        current=utterance;
        window.callLifeSpeech.push({text:utterance.text,at:performance.now()});
        setTimeout(()=>{if(current===utterance)utterance.onstart?.()},16);
        job=setTimeout(()=>{if(current===utterance){current=null;utterance.onend?.()}},425);
      }
    }});
  });
  const button=(name)=>page.getByRole('button',{name,exact:true});
  const surface=button('Керування дзвінком');
  const text=button('Написати повідомлення');
  const active=page.locator('main[data-call-screen=active]');
  const frame=active.locator('[data-avatar-ready=true] canvas');
  const face=active.locator('[data-head-mood]');
  const caption=active.locator('.video-call-caption');
  const submit=async line=>{
    if(!await text.isVisible())await surface.tap();
    await expect(text).toBeVisible();
    await text.tap();
    const field=page.getByRole('textbox',{name:'Повідомлення під час дзвінка'});
    await field.fill(line);
    await button('Надіслати повідомлення').tap();
    await expect(caption).not.toBeEmpty();
  };
  // This suite exercises the retained 3D fallback, not the default prerecorded Mira 2 call.
  expect((await page.goto(new URL('?video=0',site).href,{waitUntil:'domcontentloaded'}))?.ok()).toBe(true);
  await button('Мені є 18').tap();
  await button('Міра').tap();
  await expect(active).toHaveAttribute('data-call-connection','unset');
  await expect(frame).toBeVisible({timeout:30000});
  if(!process.env.CALL_LIFE_URL) await page.waitForFunction(()=>document.querySelector('[data-call-scene=true] canvas')?.__callHeadFramed,undefined,{timeout:15000});
  const records=[];
  for(const [line,mood,gesture,shot] of callLifeLines){
    await submit(line);
    if(mood)await expect(face,line).toHaveAttribute('data-head-mood',mood);
    if(gesture)await expect(face).not.toHaveAttribute('data-head-gesture',gesture);
    if(shot){
      if(!process.env.CALL_LIFE_URL && ['surprised','thinking'].includes(mood)){
        expect(await frame.evaluate(el=>Math.max(...(el.__callFaceLife?.brows??[0])))).toBeLessThanOrEqual(.25);
      }
      if(gesture==='wave'||gesture==='shrug'){
        // A short reply must not immediately launch a hand gesture.
        if(!process.env.CALL_LIFE_URL){
          await expect.poll(()=>frame.evaluate(el=>el.__callExpression?.view)).toBe('head');
          expect(await frame.evaluate(el=>el.__callFaceLife?.motion?.accent??null)).toBe(null);
        }
      }
      await page.screenshot({path:shots+'/'+shot+'.png',scale:'css',style:'#clean-call-controls{visibility:hidden}'});
    }
    records.push({line,mood:await face.getAttribute('data-head-mood'),gesture:await face.getAttribute('data-head-gesture')});
  }
  console.log(JSON.stringify({engine,profile:'iPhone 13',records}));
  if(!await button('Завершити дзвінок').isVisible())await surface.tap();
  await button('Завершити дзвінок').tap();
  await page.reload({waitUntil:'domcontentloaded'});
  await expect(caption).toContainText(/Минулого разу.*кіно/u,{timeout:14000});
  await expect(frame).toBeVisible({timeout:30000});
  await surface.tap();
  const get=()=>page.evaluate(()=>callLifeSpeech);
  const recentNudges=rows=>rows.slice(1); // The only first utterance is the reloaded greeting.
  await expect.poll(async()=>(await get()).length).toBe(1);
  await expect(active).not.toHaveAttribute('data-call-phase','speaking');
  if(!await button('Увімкнути мікрофон').isVisible())await surface.tap();
  await button('Увімкнути мікрофон').tap();
  await button('Дозволити мікрофон').tap();
  await expect(active).toHaveAttribute('data-call-phase','listening');
  // A noise can produce start/end without any result. It must not pin the
  // pending turn or permanently silence idle prompts.
  const quietAt=await page.evaluate(()=>{
    callLifeMic.onspeechstart();
    callLifeMic.onspeechend();
    return performance.now();
  });
  await expect.poll(async()=>recentNudges(await get()).length,{timeout:20000}).toBe(1);
  const before=await get(),first=recentNudges(before)[0];
  expect(first.at-quietAt).toBeGreaterThanOrEqual(15000);
  await expect.poll(async()=>recentNudges(await get()).length,{timeout:46000}).toBe(2);
  const second=recentNudges(await get())[1];
  expect(second.at-first.at).toBeGreaterThanOrEqual(40000);
  expect(second.text).not.toBe(first.text);
  await submit('Давай трохи помовчимо.');
  await expect(caption).not.toBeEmpty();
  expect(errors).toEqual([]);
  console.log(JSON.stringify({browserRecall:true,idleAfterMs:Math.round(first.at-quietAt),noFinalRegression:true,nudgeGapMs:Math.round(second.at-first.at),viewport:page.viewportSize(),errors}));
}finally{await browser?.close();server?.kill()}
