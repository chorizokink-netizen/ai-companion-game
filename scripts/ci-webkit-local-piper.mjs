import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {availableParallelism} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {devices,webkit} from '@playwright/test';
import {MARKO_ENABLED} from '../shared/companions.mjs';

const site=process.env.PIPER_URL||'http://127.0.0.1:4186/ai-companion-game/';
const base=new URL(site);
const server=process.env.PIPER_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{
  env:{...process.env,REVIEW_PORT:'4186',REVIEW_DIST:process.env.PIPER_DIST||'dist-call'},stdio:['ignore','inherit','inherit','ipc'],
});
const voiceNetwork=value=>new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Preview network switch timed out')),3000);
  server.once('message',event=>{
    clearTimeout(timer);
    if(event?.type!=='voice-offline-state'||event.value!==value)reject(Error('Unexpected preview state'));
    else resolve();
  });
  server.send({type:'simulate-voice-offline',value});
});
const results=[];
let browser;
try{
  if(server)for(let attempt=0;;attempt++){
    if(await fetch(site).then(r=>r.ok,()=>false))break;
    if(attempt>=65||server.exitCode!==null)throw Error('Local review build unavailable');
    await delay(100);
  }
  const browserEnv={...process.env};
  // Avoid letting software WebGL occupy every runner thread alongside ONNX and the audio clock.
  if(browserEnv.LIBGL_ALWAYS_SOFTWARE==='1'){
    browserEnv.LP_NUM_THREADS=String(Math.max(1,Math.min(4,availableParallelism(),Number(browserEnv.LP_NUM_THREADS)||4)));
  }
  browser=await webkit.launch({env:browserEnv});
  for(const [cast,button] of [['female','Міра'],...(MARKO_ENABLED?[['male','Марко']]:[])]){
    const context=await browser.newContext({...devices['Desktop Safari'],locale:'uk-UA',timezoneId:'Europe/Warsaw'});
    let requests=[],errors=[];
    try{
      const page=await context.newPage();
      page.on('request',req=>requests.push(req.url()));
      page.on('pageerror',err=>errors.push(String(err)));
      await page.addInitScript(()=>{
        // Pin daytime so the same cold greeting is reproduced across time zones.
        Date.prototype.getHours=()=>12;
        const speech=window.speechSynthesis;
        const old=speech?.speak?.bind(speech);
        window.legacyAudible=0;
        if(old)speech.speak=(utterance)=>{if(utterance.volume!==0)window.legacyAudible++;return old(utterance)};
      });
      const b=name=>page.getByRole('button',{name,exact:true});
      await page.goto(new URL('?video=0',site).href);
      await b('Мені є 18').click();
      await page.getByRole('heading',{name:'Обери співрозмовника'}).waitFor();

      assert.equal(await b('Марко').count(),MARKO_ENABLED?1:0);
      await b(button).click();
      await page.locator('main[data-call-screen=active]').waitFor();
      const canvas=page.locator('.companion-canvas[data-call-scene=true][data-scene-ready=true] canvas');
      if(server)await canvas.waitFor({timeout:45000});
      const surface=b('Керування дзвінком');
      const piperMarks=()=>page.evaluate(()=>performance.getEntriesByName('tykho:local-voice-start').map(e=>({time:e.startTime,...e.detail})));
      assert.equal((await piperMarks()).length,0,'no playback before the surface tap');
      await surface.evaluate(el=>el.addEventListener('pointerup',()=>performance.mark('test:answer'),{once:true,capture:true}));
      await surface.click();
      await page.waitForFunction(()=>performance.getEntriesByName('tykho:local-voice-start').length===1,undefined,{timeout:20000});
      if(server)await page.waitForFunction(()=>document.querySelector('[data-call-scene=true] canvas')?.__callMouthProbe?.source==='viseme',
        undefined,{timeout:8000});
      const first=(await piperMarks())[0];
      assert.equal(first.source,'bundled');
      assert.equal(first.cast,cast);
      const answer=await page.evaluate(()=>performance.getEntriesByName('test:answer')[0]?.startTime);
      assert.ok(Number.isFinite(answer)&&first.time>=answer);
      const menu=b('Написати повідомлення');
      if(!await menu.isVisible())await surface.click();
      await menu.click();
      await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill('Мене звати Олена.');
      const submit=b('Надіслати повідомлення');
      await submit.evaluate(el=>el.addEventListener('click',()=>performance.mark('test:send'),{once:true,capture:true}));
      await submit.click();
      await page.waitForFunction(()=>performance.getEntriesByName('tykho:local-voice-start').length>=2,undefined,{timeout:40000});
      const second=(await piperMarks())[1];
      assert.equal(second.source,'piper');
      assert.equal(second.cast,cast);
      const send=await page.evaluate(()=>performance.getEntriesByName('test:send')[0]?.startTime);
      assert.ok(Number.isFinite(send)&&second.time>=send);
      await page.waitForFunction(send=>performance.getEntriesByName('tykho:local-voice-chunk')
        .some(e=>e.startTime>=send&&e.detail.index===1),send,{timeout:15000});
      const chunks=await page.evaluate(send=>performance.getEntriesByName('tykho:local-voice-chunk')
        .filter(e=>e.startTime>=send).map(e=>({time:e.startTime,...e.detail})),send);
      assert.deepEqual(chunks.slice(0,2).map(chunk=>chunk.index),[0,1],'two clips in speech order');
      assert.ok(chunks[1].time>chunks[0].time+chunks[0].durationMs-250,'clips do not overlap');
      assert.equal((await piperMarks()).length,2,'one start per reply, not per clip');
      if(server)await page.waitForFunction(()=>document.querySelector('[data-call-scene=true] canvas')?.__callMouthProbe?.source==='viseme',
        undefined,{timeout:8000});
      assert.equal(await page.evaluate(()=>window.legacyAudible),0,'never use audible OS TTS on healthy Ukrainian path');
      assert.deepEqual(errors,[]);
      assert.deepEqual(requests.filter(url=>/^https?:/.test(url)&&new URL(url).origin!==base.origin),[],'no CDN and no server TTS');
      let cached=false;
      if(server){
        const required=['uk_UA-ukrainian_tts-medium-q8.onnx','uk_UA-ukrainian_tts-medium.onnx.json',
          'ort-wasm-simd-threaded.wasm','ort-wasm-simd-threaded.mjs','greeting-'+cast+'-day.wav']
          .map(path=>new URL('voice/'+path,site).href);
        const cachedProbe=()=>page.evaluate(async assets=>{
          for(const key of await caches.keys())if(key.startsWith('tykho-voice:')){
            const cache=await caches.open(key);
            if((await Promise.all(assets.map(url=>cache.match(url)))).every(hit=>hit?.ok))return true;
          }
          return false;
        },required);
        for(let i=0;i<30&&!cached;i++){cached=await cachedProbe();if(!cached)await delay(200)}
        assert.equal(cached,true,'service worker cache contains model, runtime and greeting');
        await page.waitForFunction(()=>Boolean(navigator.serviceWorker?.controller),undefined,{timeout:20000});
        await voiceNetwork(true);
        try{
          assert.equal(await page.evaluate(async urls=>(await Promise.all(urls.map(url=>fetch(url)))).every(r=>r.ok),required),true,
            'service worker serves voice files while the origin refuses voice requests');
        }finally{await voiceNetwork(false)}
      }
      const result={profile:'Desktop Safari WebKit',cast,coldGreetingMs:Math.round(first.time-answer),
        firstDynamicReplyMs:Math.round(second.time-send),sameOriginOnly:true,voiceCacheOffline:cached,visemesChecked:Boolean(server)};
      console.log(JSON.stringify(result));
      results.push(result);
    }catch(error){
      const page=context.pages()[0];
      const marks=await page?.evaluate(()=>performance.getEntriesByType('mark')
        .filter(mark=>/^(?:test:|tykho:(?:local-voice-|piper-warm))/.test(mark.name))
        .map(mark=>({name:mark.name,time:Math.round(mark.startTime),detail:mark.detail}))).catch(()=>null);
      console.error(JSON.stringify({cast,marks,errors}));
      throw error;
    }finally{await context.close()}
  }
  const out=process.env.PIPER_ARTIFACTS||'artifacts';
  await mkdir(out,{recursive:true});
  await writeFile(out+'/local-piper-desktop-webkit.json',JSON.stringify(results,null,2)+'\n');
}finally{await browser?.close();server?.kill()}
