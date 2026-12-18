import http from 'node:http';
import path from 'node:path';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {devices,webkit,expect} from '@playwright/test';
import sharp from 'sharp';
const out=path.resolve(process.env.NEURAL_PREVIEW_REVIEW??'status/review/neural-preview-v3');
await mkdir(out,{recursive:true});
const prefix='/ai-companion-game/';
const root=path.resolve(process.env.NEURAL_PREVIEW_DIST??'dist');
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.wasm':'application/wasm','.wav':'audio/wav','.onnx':'application/octet-stream','.css':'text/css','.json':'application/json','.webp':'image/webp','.mp4':'video/mp4','.m4a':'audio/mp4','.wasm':'application/wasm'};
let cut=false,cuts=0,blockHD=false;
const server=http.createServer(async(req,res)=>{
  if(cut){cuts++;res.destroy();return;}
  const url=new URL(req.url,'http://127.0.0.1');
  if(blockHD&&url.pathname.includes('/media-r2/neural-packs/v2/')){res.writeHead(404).end();return;}
  if(!url.pathname.startsWith(prefix)){res.writeHead(404).end();return}
  const name=url.pathname.slice(prefix.length)+(url.pathname.endsWith('/')?'index.html':'');
  try{const data=await readFile(path.join(root,name));res.writeHead(200,{'content-type':types[path.extname(name)]??'application/octet-stream'}).end(data);}
  catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const rootUrl='http://127.0.0.1:'+server.address().port+prefix;
const url=process.env.NEURAL_PREVIEW_URL??rootUrl+'preview/neural/';
const live=!!process.env.NEURAL_PREVIEW_URL;
const browser=await webkit.launch(process.env.NEURAL_WEBKIT_EXECUTABLE?{executablePath:process.env.NEURAL_WEBKIT_EXECUTABLE}:{});
const result=[];
const ids=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'];
const names=['Міра 1','Міра 2','Міра 3','Марко 1','Марко 2','Марко 3'];
async function proof(page,frame){
  const png=await page.screenshot();
  const stats=await sharp(png).extract({left:35,top:170,width:250,height:215}).greyscale().stats();
  expect(stats.channels[0].mean).toBeGreaterThan(20);
  if(frame)await sharp(png).webp({quality:82}).toFile(path.join(out,frame+'.webp'));
  return Number(stats.channels[0].mean.toFixed(2));
}
try{
 for(const [profile,device,height,hour] of [['iphone13','iPhone 13',844,12],['iphonese','iPhone SE',667,23]]){
  const context=await browser.newContext({...devices[device],locale:'uk-UA',timezoneId:'UTC',viewport:{width:profile==='iphone13'?390:375,height}});
  const page=await context.newPage(), errors=[];
  page.on('pageerror',error=>errors.push(String(error)));
  await page.addInitScript(hour=>{
    Date.prototype.getHours=()=>hour;
    // Browser-profile automation cannot supply physical mic permission or a
    // dictation service. Exercise the real preview adapter through its API.
    let starts=0,stops=0,run;
    const fake=class{
      start(){run=this;starts++;queueMicrotask(()=>this.onstart?.());}
      abort(){stops++;}
    };
    Object.defineProperty(window,'SpeechRecognition',{value:fake});
    Object.defineProperty(window,'webkitSpeechRecognition',{value:fake});
    window.micFixture={
      info:()=>({starts,stops,lang:run?.lang,continuous:run?.continuous}),
      say(text){const item=[{transcript:text}];item.isFinal=true;run.onresult?.({resultIndex:0,results:[item]});},
      deny(){run.onerror?.({error:'not-allowed'});}
    };
    // Confirm actual decoded PCM reaches an active Web Audio source.
    const C=window.AudioBufferSourceNode?.prototype;
    window.audioStarts=[];
    for(const [Ctor,method] of [[C,'start']])if(Ctor){
      const original=Ctor[method];
      Ctor[method]=function(...a){
        const data=this.buffer?.getChannelData(0);
        if(data){
          let total=0;for(let i=0;i<data.length;i+=8)total+=data[i]*data[i];
          window.audioStarts.push({rms:Math.sqrt(total/Math.ceil(data.length/8)),duration:this.buffer.duration,rate:this.playbackRate.value,running:this.context.state==='running'});
        }
        return original.apply(this,a);
      };
    }
    window.dissolves=[];
    new MutationObserver(records=>{
      for(const {target} of records){
        if(!target.matches?.('.film[data-front=true][data-dissolve=true]'))continue;
        requestAnimationFrame(()=>{
          const back=[...document.querySelectorAll('.film')].find(v=>v!==target&&v.dataset.ready==='true'&&v.dataset.front==='false');
          const animation=target.getAnimations()[0];
          if(animation&&back)window.dissolves.push({duration:animation.effect.getTiming().duration,backOpacity:+getComputedStyle(back).opacity,ready:back.readyState,frontWidth:target.videoWidth});
        });
      }
    }).observe(document,{subtree:true,attributes:true,attributeFilter:['data-dissolve','data-front','data-ready']});
  },hour);
  if(!live&&process.env.NEURAL_ROOT_SW==='1'){
    // Confirm the nested service worker can claim despite the existing root PWA.
    await page.goto(rootUrl);
    await page.evaluate(async()=>{await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;});
  }
  await page.goto(url);
  await expect(page.locator('[data-face]')).toHaveText(names);
  await page.waitForFunction(()=>[...document.querySelectorAll('#faces img')].every(i=>i.complete&&i.naturalWidth>0));
  await proof(page,profile+'-choice');
  for(const [i,id] of ids.entries()){
    if(live&&i!==(profile==='iphone13'?0:4))continue;
    const screenshot=i===(profile==='iphone13'?0:4);
    await page.locator('[data-face="'+id+'"]').click();
    await expect(page.locator('#call')).toHaveAttribute('data-screen','incoming');
    if(screenshot)await proof(page,profile+'-incoming');
    await page.getByRole('button',{name:'Відповісти'}).click();
    const screen=page.locator('#call');
    await expect(screen).toHaveAttribute('data-clip',hour===12?'intro-day':'intro-night',{timeout:14000});
    const first=Number(await screen.getAttribute('data-first-frame'));
    await expect(screen).toHaveAttribute('data-audio','playing');
    await expect(screen).toHaveAttribute('data-pack','hd');
    await expect(screen).toHaveAttribute('data-mic','listening');
    await expect(page.locator('#controls')).toBeHidden();
    await expect(page.locator('#say')).toBeHidden();
    const dimensions=await page.locator('.film[data-front=true]').first().evaluate(v=>[v.videoWidth,v.videoHeight]);
    expect(dimensions).toEqual([720,1280]);
    await expect(page.locator('#caption')).toContainText(hour===12?'Привіт!':'Не спиться?');
    const audio=await page.evaluate(()=>window.audioStarts.at(-1));
    expect(audio.running).toBe(true);expect(audio.rms).toBeGreaterThan(.015);expect(audio.rate).toBeCloseTo(hour===12?1:.9,2);
    const luma=screenshot?await proof(page,profile+'-speech'):null;
    await expect(screen).toHaveAttribute('data-clip','listen',{timeout:8500});
    await expect(screen).toHaveAttribute('data-cache','ready',{timeout:15000});
    const transitions=await page.evaluate(()=>window.dissolves.splice(0));
    expect(transitions.some(x=>x.duration===200&&x.backOpacity===1&&x.ready>=2&&x.frontWidth>0)).toBe(true);
    result.push({profile,id,firstFrameMs:first,voice:audio,transitions:transitions.length,screenshotMeanLuma:luma});
    if(screenshot){
      const fixture=await page.evaluate(()=>window.micFixture.info());
      expect(fixture.lang).toBe('uk-UA');expect(fixture.continuous).toBe(true);
      await page.waitForTimeout(380);
      await page.evaluate(()=>window.micFixture.say('Мене звати Павло'));
      await expect(screen).toHaveAttribute('data-reply','piper',{timeout:15000});
      await expect(page.locator('#caption')).toContainText('Павле',{timeout:35000});
      await expect(screen).toHaveAttribute('data-audio','playing',{timeout:15000});
      const timing=await screen.evaluate(el=>({think:Number(el.dataset.thinkStarted),voice:Number(el.dataset.voiceStarted)}));
      expect(timing.voice-timing.think).toBeGreaterThanOrEqual(490);
      result.at(-1).thinkToPiperMs=Math.round(timing.voice-timing.think);
      await page.waitForFunction(()=>!document.querySelector('#mouth-motion').hidden);
      await expect(screen).toHaveAttribute('data-audio','idle',{timeout:15000});
      // Clear this fixture name to keep the cached-intro assertions independent.
      await page.locator('#surface').click();
      await page.getByRole('button',{name:'Пам’ять',exact:true}).click();
      await page.getByRole('button',{name:'Очистити пам’ять'}).click();
      await page.getByRole('button',{name:'Готово'}).click();
      await expect(page.locator('#controls')).toBeHidden();
      await page.locator('#surface').click();
      await expect(page.locator('#controls')).toBeVisible();
      await expect(page.locator('#say')).toBeHidden();
      const elapsed=await page.evaluate(()=>{const start=performance.now();return new Promise(resolve=>{
        const el=document.querySelector('#controls');
        new MutationObserver((_,observer)=>{if(el.hidden){observer.disconnect();resolve(performance.now()-start)}}).observe(el,{attributes:true,attributeFilter:['hidden']});
      });});
      expect(elapsed).toBeGreaterThan(2650);expect(elapsed).toBeLessThan(3250);
      result.at(-1).autoHideMs=Math.round(elapsed);
      await page.locator('#surface').click();
      await page.evaluate(()=>window.micFixture.deny());
      await expect(page.locator('#mic-state')).toContainText('Немає доступу');
      await page.getByRole('button',{name:'Написати',exact:true}).click();
      await expect(page.locator('#say')).toBeVisible();
      await expect(page.locator('#controls')).toBeHidden();
      await page.getByRole('button',{name:'Закрити поле'}).click();
      await expect(page.locator('#say')).toBeHidden();
    }
    await page.locator('#surface').click();
    await page.getByRole('button',{name:'Інше обличчя'}).click();
    await expect(page.locator('#choose')).toBeVisible();
  }
  if(!live){
    await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/preview/neural/offline.js'));
    cut=true;
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('[data-face="'+(profile==='iphone13'?'mira-1':'marko-2')+'"]').click();
    await page.getByRole('button',{name:'Відповісти'}).click();
    await expect(page.locator('#call')).toHaveAttribute('data-audio','playing',{timeout:10000});
    await expect(page.locator('#caption')).toContainText(hour===12?'Привіт!':'Не спиться?');
    await proof(page,profile+'-offline');
    cut=false;
  }
  expect(errors).toEqual([]);
  await context.close();
  if(!live&&profile==='iphone13'){
    blockHD=true;
    const fallback=await browser.newPage({...devices['iPhone 13']});
    await fallback.goto(url);
    await fallback.locator('[data-face="mira-1"]').click();
    await fallback.getByRole('button',{name:'Відповісти'}).click();
    await expect(fallback.locator('#call')).toHaveAttribute('data-pack','sd');
    await expect(fallback.locator('#call')).toHaveAttribute('data-audio','playing');
    expect(await fallback.locator('.film[data-front=true]').first().evaluate(v=>v.videoWidth)).toBe(360);
    await fallback.close();
    blockHD=false;
  }
 }
 await writeFile(path.join(out,'browser.json'),JSON.stringify({url:live?url:prefix+'preview/neural/',engine:browser.version(),physicalDevice:false,microphone:'browser API test double',sdFallback:!live,offlineSocketCut:!live,cuts,results:result},null,2)+'\n');
 console.log(JSON.stringify({profiles:2,calls:result.length,firstFrameMs:result.map(x=>x.firstFrameMs),offline:!live}));
}finally{await browser.close();server.close();}
