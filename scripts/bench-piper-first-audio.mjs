import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {devices,webkit} from '@playwright/test';

const site=process.env.PIPER_URL||'http://127.0.0.1:4189/ai-companion-game/';
const server=process.env.PIPER_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{
  env:{...process.env,REVIEW_PORT:'4189',REVIEW_DIST:process.env.PIPER_DIST||'dist-review'},stdio:'inherit',
});
const standalone=process.env.PIPER_STANDALONE!=='0';
const early=standalone&&process.env.PIPER_EARLY==='1';
const prompts=['Мене звати Олена.','Завтра в мене співбесіда.','Сьогодні я дуже втомилася.',
  'Можеш порадити мені фільм?','Я люблю малювати аквареллю.'];
const rows=[];
let browser;
try{
  if(server)for(let attempt=0;;attempt++){
    if(await fetch(site).then(r=>r.ok,()=>false))break;
    if(attempt>=65||server.exitCode!==null)throw Error('Local review build unavailable');
    await delay(100);
  }
  browser=await webkit.launch({env:{...process.env,LP_NUM_THREADS:process.env.LP_NUM_THREADS||'4'}});
  for(const name of (process.env.PIPER_PROFILES?.split(',')??['iPhone 13','iPhone SE'])){
    for(const [index,prompt] of prompts.entries()){
      const cast=index%2===0?'female':'male';
      const context=await browser.newContext({...devices[name],locale:'uk-UA',timezoneId:'Europe/Warsaw'});
      try{
        const page=await context.newPage(),errors=[];
        page.on('pageerror',error=>errors.push(String(error)));
        await page.addInitScript(standalone=>{
          Date.prototype.getHours=()=>12;
          Object.defineProperty(navigator,'standalone',{get:()=>standalone});
          const speech=window.speechSynthesis;
          const old=speech?.speak?.bind(speech);
          window.legacyAudible=0;
          if(old)speech.speak=(utterance)=>{if(utterance.volume!==0)window.legacyAudible++;return old(utterance)};
          const wave=AudioBufferSourceNode.prototype.start;
          window.piperPlay=[];
          AudioBufferSourceNode.prototype.start=function(...args){
            const result=wave.apply(this,args);
            if(this.buffer?.duration>.08){
              const at=performance.now(), hz=this.buffer.sampleRate;
              const rate=this.playbackRate.value||1, pcm=this.buffer.getChannelData(0);
              const windowSize=Math.round(hz*.01);
              let sustained=0,onset=null;
              // Three 10 ms windows at RMS >= -50.5 dBFS, report their start.
              for(let i=0;i+windowSize<=pcm.length;i+=windowSize){
                let sum=0;
                for(let j=i;j<i+windowSize;j++)sum+=pcm[j]*pcm[j];
                sustained=sum/windowSize>=.003**2?sustained+1:0;
                if(sustained===3){onset=(i-2*windowSize)/hz/rate*1000;break}
              }
              window.piperPlay.push({at,duration:this.buffer.duration,onset});
            }
            return result;
          };
        },standalone);
        const b=name=>page.getByRole('button',{name,exact:true});
        await page.goto(site);
        assert.equal(await page.evaluate(async ()=>(await caches.keys()).some(k=>k.startsWith('tykho-voice:'))),false,'fresh voice cache');
        await b('Мені є 18').tap();
        await b(cast==='male'?'Марко':'Міра').tap();
        if(standalone)await page.locator('main[data-call-screen=incoming]').waitFor();
        if(early)await b('Відповісти').tap();
        // Let the ordinary 1.5-second ring finish, then tap the real call surface.
        await page.locator('main[data-call-screen=active]').waitFor();
        const marks=()=>page.evaluate(()=>performance.getEntriesByName('tykho:local-voice-start')
          .map(e=>({at:e.startTime,...e.detail})));
        const surface=b('Керування дзвінком'),menu=b('Написати повідомлення');
        const submit=b('Надіслати повідомлення');
        if(!early&&!await marks().then(items=>items.length))await surface.tap();
        await page.waitForFunction(()=>performance.getEntriesByName('tykho:local-voice-start').length===1,undefined,{timeout:20000});
        const warmBeforeAnswer=await page.evaluate(()=>{
          const began=(performance.getEntriesByName('tykho:piper-prepare-start')[0]??
            performance.getEntriesByName('tykho:piper-warm-start')[0])?.startTime;
          const ready=performance.getEntriesByName('tykho:piper-warm-ready').at(-1)?.startTime;
          const answered=performance.getEntriesByName('tykho:incoming-answer').at(-1)?.startTime;
          return {started:began!=null&&answered!=null?Math.round(answered-began):null,ready:ready!=null&&answered!=null?Math.round(answered-ready):null};
        });
        const run=async value=>{
          if(!await menu.isVisible())await surface.tap();
          await menu.tap();
          await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill(value);
          const n=(await marks()).length;
          await submit.evaluate(el=>el.addEventListener('click',()=>performance.mark('test:send'),{once:true,capture:true}));
          await submit.tap();
          await page.waitForFunction(n=>performance.getEntriesByName('tykho:local-voice-start').length>n,n,{timeout:35000});
          const played=(await marks())[n];
          assert.equal(played.source,'piper','exclude canned acknowledgements');
          assert.equal(played.cast,cast);
          const measurement=await page.evaluate(at=>{
            const sent=performance.getEntriesByName('test:send').at(-1).startTime;
            const played=window.piperPlay.find(clip=>Math.abs(clip.at-at)<15);
            return {delta:Math.round((played?.at??NaN)-sent),firstClipMs:Math.round((played?.duration??0)*1000),
              onsetMs:played?.onset==null?null:Math.round(played.onset),
              speechMs:played?.onset==null?null:Math.round(played.at-sent+played.onset)};
          },played.at);
          assert.ok(measurement.delta>=0&&measurement.firstClipMs>0,'measure real WAV scheduled, not worker-ready');
          return measurement;
        };
        const cold=await run(prompt);
        // Current session remains live; let every segment finish before the next turn.
        await page.waitForFunction(()=>document.querySelector('main[data-call-screen=active]')?.dataset.callPhase!=='speaking',
          undefined,{timeout:25000});
        const warm=await run(prompt);
        assert.equal(await page.evaluate(()=>window.legacyAudible),0);
        assert.deepEqual(errors,[]);
        const row={profile:name,mode:early?'early-answer':standalone?'incoming':'tab',cast,prompt,warmBeforeAnswer,cold,warm};
        console.log(JSON.stringify(row));
        rows.push(row);
        if(process.env.PIPER_BENCH_RESULT)await writeFile(process.env.PIPER_BENCH_RESULT,JSON.stringify(rows,null,2)+'\n');
      }finally{await context.close()}
    }
  }
}finally{await browser?.close();server?.kill()}
