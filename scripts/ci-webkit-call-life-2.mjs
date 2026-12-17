import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium,devices,expect,webkit} from '@playwright/test';


const engine=process.env.CALL_ENGINE==='chromium'?'chromium':'webkit';
const site=process.env.CALL_LIFE_URL||'http://127.0.0.1:4189/ai-companion-game/';
const shots=process.env.CALL_LIFE_SHOTS||'status/review/call-life-2';
const avatar=process.env.CALL_AVATAR==='male'?'male':'female';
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
  await page.route(url=>url.origin===new URL(site).origin&&url.pathname.startsWith(new URL('voice/',site).pathname),
    route=>route.fulfill({status:200,body:'unavailable in motion fixture'}));
  // This fixture verifies the ordinary greeting and wave, independent of CI run time.
  await page.addInitScript(()=>{Date.prototype.getHours=()=>12});
  const errors=[];
  page.on('pageerror',error=>errors.push(String(error)));
  await page.addInitScript(()=>{
    window.__callMotionReview=true;
    window.callLifeSpeech=[];
    class Recognition {
      start(){window.callLifeMic=this;this.onstart?.()}
      abort(){}
    }
    Object.defineProperty(window,'webkitSpeechRecognition',{configurable:true,value:Recognition});
    if(window.SpeechRecognition)Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:Recognition});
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
  const probe=()=>frame.evaluate(el=>el.__callExpression);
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
  expect((await page.goto(site,{waitUntil:'domcontentloaded'}))?.ok()).toBe(true);
  await button('Мені є 18').tap();
  await button(avatar==='male'?'Марко':'Міра').tap();
  await expect(active).toHaveAttribute('data-call-connection','unset');
  await expect(frame).toBeVisible({timeout:30000});
  await page.waitForFunction(()=>performance.getEntriesByName('tykho:wave-hand-visible').length>0,undefined,{timeout:10000})
    .catch(async error=>{
      console.error('Greeting hand trace',JSON.stringify(await frame.evaluate(el=>el.__callHandTrace?.filter((_,i)=>i%6===0))));
      throw error;
    });
  if(!process.env.CALL_LIFE_URL) await page.waitForFunction(()=>document.querySelector('[data-call-scene=true] canvas')?.__callHeadFramed,undefined,{timeout:15000});

  const live=!!process.env.CALL_LIFE_URL;
  if(live){
    const bundle=await page.evaluate(()=>performance.getEntriesByType('resource').map(row=>row.name)
      .find(url=>/\/TalkingHeadScene-[\w-]+\.js(?:\?|$)/u.test(url)));
    expect(new URL(bundle).origin).toBe(new URL(site).origin);
    expect(await fetch(bundle).then(r=>r.text())).toContain('tykho-shrug');
  }
  const shot=async name=>{if(!live&&avatar==='female')
    await page.screenshot({path:shots+'/'+name+'.png',scale:'css',style:'#clean-call-controls{visibility:hidden}'})};
  const close=async()=>{if(!live){const p=await probe();expect(p.view).toBe('head');expect(p.radius).toBeCloseTo(normal.radius,3)}};
  const normal=live?null:await probe();
  await submit('\u0411\u0443\u0432\u0430\u0439!');
  await expect(face).toHaveAttribute('data-head-gesture','wave');
  if(!live){
    await expect.poll(async()=>{const {hand}=await probe();return !!hand&&Math.abs(hand[0])<.90&&hand[1]>-.23&&hand[1]<.50},{intervals:[45,75,90]}).toBe(true);
    await delay(155);
  }
  await close();await shot('01-wave');
  const wave=live?null:await probe();
  await delay(1530);
  const rest=live?null:await probe();
  await submit('\u042f \u043d\u0435 \u0437\u043d\u0430\u044e, \u0449\u043e \u043e\u0431\u0440\u0430\u0442\u0438.');
  await expect(face).toHaveAttribute('data-head-gesture','shrug');
  await delay(375);
  await close();await shot('02-shrug');
  const shrug=live?null:await probe();
  if(!live)expect(Math.min(...shrug.shoulders.map((y,i)=>y-rest.shoulders[i]))).toBeGreaterThan(.020);

  await delay(1000);
  if(!await page.locator('#clean-call-controls').isVisible())await surface.tap();
  await page.locator('#clean-call-controls button').filter({has:page.locator('svg.lucide-mic-off')}).tap();
  await expect(face).toHaveAttribute('data-head-phase','listening');
  await page.evaluate(()=>window.callLifeMic.onspeechstart());
  await page.waitForTimeout(1000);
  await close();await shot('03-listening-a');
  const listenA=live?null:await probe();
  if(!live)expect(listenA.gazeOverride).toBeNull();
  await page.evaluate(()=>window.callLifeMic.onspeechend());
  let nod;
  if(!live){
    await expect.poll(async()=>(await probe()).headX-listenA.headX,{intervals:[30,40,45],timeout:800}).toBeGreaterThan(.025);
    nod=await probe();
    await expect.poll(async()=>{const p=await probe();return Math.abs(p.headZ-listenA.headZ)>.060&&p.poseIndex!==listenA.poseIndex},{timeout:5800}).toBe(true);
    await expect.poll(async()=>(await probe()).blinkCount,{timeout:4900}).toBeGreaterThan(0);
  }
  await close();await shot('04-listening-b');
  const listenB=live?null:await probe();
  // Repeat a thinking response after a neutral one so it is a new glance.
  await submit('\u0414\u044f\u043a\u0443\u044e.');
  await expect(face).toHaveAttribute('data-head-mood','neutral');
  await submit('\u042f\u043a \u0433\u0430\u0434\u0430\u0454\u0448, \u0449\u043e \u043e\u0431\u0440\u0430\u0442\u0438?');
  await expect(face).toHaveAttribute('data-head-mood','thinking');
  let thinking;
  if(!live){
    await expect.poll(async()=>(await probe()).glancing,{intervals:[35,55,80]}).toBe(true);
    await expect.poll(async()=>{const p=await probe();return p.glancing&&Math.abs(p.gaze-p.glanceFrom)>.20},{intervals:[35,55,80],timeout:800}).toBe(true);
    await close();await shot('05-thinking');thinking=await probe();
    await expect.poll(async()=>(await probe()).glancing,{intervals:[45,75]}).toBe(false);
    expect((await probe()).gazeOverride).toBeNull();
  }
  expect(errors).toEqual([]);
  console.log(JSON.stringify({engine,avatar,live,viewport:page.viewportSize(),normal,wave,rest,shrug,listenA,nod,listenB,thinking,errors}));
}finally{await browser?.close();server?.kill()}
