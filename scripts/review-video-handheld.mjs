import {devices,expect} from '@playwright/test';
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import sharp from 'sharp';
import {videoSelfieFiles,videoSelfieMaxBytes,videoSelfieScenes} from '../src/call-video-handheld.js';
import {continuitySelfieFiles} from '../src/call-selfie-continuity.js';

const ffmpeg=promisify(execFile), hash=buffer=>createHash('sha256').update(buffer).digest('hex');
const faces=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'];
const toggle='input[data-call-video-handheld]';
const img='[data-call-photo-peek="selfie"] img';
const key='tykho:video-handheld-v1';

export async function reviewVideoHandheld(browser,url,{record=false}={}){
  const out=path.resolve(process.env.HANDHELD_REVIEW??'status/review/video-handheld');
  await mkdir(out,{recursive:true});
  const summary={engine:browser.version(),physicalDevice:false,entry:url,profiles:[],allSelfies:{}};
  const shots=async (page,name)=>sharp(await page.screenshot()).resize({width:390}).webp({quality:79}).toFile(path.join(out,name+'.webp'));
  async function profile(device,id,reducedMotion='no-preference'){
    const gender=id.startsWith('mira')?'female':'male';
    const context=await browser.newContext({...devices[device],locale:'uk-UA',reducedMotion});
    await context.addInitScript(({id,gender,reaction})=>{
      if(location.pathname.endsWith('/video-mode/')){
        Date.prototype.getHours=()=>12;
        class Mic {start(){this.onstart?.();}abort(){}}
        Object.defineProperty(window,'SpeechRecognition',{value:Mic});
        Object.defineProperty(window,'webkitSpeechRecognition',{value:Mic});
        let offset=0;
        const now=performance.now.bind(performance);
        window.advancePhotoCooldown=()=>{offset+=180_000;};
        Object.defineProperty(performance,'now',{value:()=>now()+offset});
        // Opt-in regression observation of the real production reaction player.
        if(!reaction)return;
        window.reactionSmoke=[];
        window.__tykhoReactionProbe=row=>window.reactionSmoke.push(row);
        return;
      }
      localStorage.setItem('tykho:age','true');
      localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
      localStorage.setItem('tykho:call-video-v1',JSON.stringify({enabled:true,faces:{female:'mira-1',male:'marko-3'}}));
    },{id,gender,reaction:process.env.HANDHELD_VERIFY_LOCATION_REACTION==='1'});
    const page=await context.newPage(),requested=new Set();
    page.on('request',req=>requested.add(req.url()));
    const frame=page.frameLocator('iframe[data-call-video-frame]');
    const call=frame.locator('#call'), drift=frame.locator('#video-camera-drift'),shift=frame.locator('#video-camera-shift');
    const active=async()=>{
      await frame.getByRole('button',{name:'Відповісти'}).tap();
      await expect(call).toHaveAttribute('data-first-frame',/\d+/,{timeout:25000});
      await expect(call).toHaveAttribute('data-audio','idle',{timeout:25000});
      // Greeting captions clear on the next turn; the settings and motion
      // screenshots intentionally preserve the real call UI.
    };
    const mode=()=>shift.evaluate(n=>n.dataset.composition==='single'
      ? getComputedStyle(n).animationName.includes('video-breath-single')?'video-breath':'none'
      : getComputedStyle(n.querySelector('#video-camera-drift')).animationName);
    const settings=async()=>{
      await frame.locator('#surface').tap();
      await frame.getByRole('button',{name:'Налаштування гри',exact:true}).tap();
      await expect(page.locator(toggle)).toBeVisible();
    };
    const close=()=>page.locator('[data-call-video-settings]').getByRole('button',{name:'Закрити',exact:true}).tap();
    const self=async(line='Скинь селфі')=>{
      await frame.locator('#surface').tap();
      await frame.getByRole('button',{name:'Написати',exact:true}).tap();
      await frame.getByRole('textbox',{name:'Твоя репліка'}).fill(line);
      await frame.getByRole('button',{name:'Надіслати',exact:true}).tap();
      await expect(frame.locator(img)).toBeVisible({timeout:15000});
      const asset=await frame.locator(img).evaluate(async node=>{
        await node.decode();
        return {w:node.naturalWidth,h:node.naturalHeight,body:[...new Uint8Array(await (await fetch(node.src)).arrayBuffer())]};
      });
      expect([asset.w,asset.h]).toEqual([480,640]);
      await frame.getByRole('button',{name:'Відкрити фото: Селфі',exact:true}).tap();
      const expanded=frame.locator('dialog[open].preview-photo-dialog img');
      await expect(expanded).toBeVisible();
      await expanded.evaluate(async node=>{
        await node.decode();
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      });
      return hash(Buffer.from(asset.body));
    };
    const result={device,portrait:id,shots:[]};
    try{
      await page.goto(new URL('?video=1',url).href,{timeout:45000});
      await expect(call).toHaveAttribute('data-screen','incoming');
      expect([...requested].some(uri=>/\/selfies-v\d+\//.test(uri))).toBe(false);
      await active();
      if(reducedMotion==='reduce'){
        expect(await mode()).toBe('none');
        expect(await shift.evaluate(n=>getComputedStyle(n).transform)).toBe('none');
        result.reducedMotionStatic=true;
        return result;
      }
      await expect.poll(mode).toBe('video-breath');
      const transform=()=>shift.evaluate(n=>n.dataset.composition==='single'
        ?getComputedStyle(n).translate:getComputedStyle(n.querySelector('#video-camera-drift')).transform);
      const initial=await transform();
      await expect.poll(transform).not.toBe(initial);
      expect(await frame.locator('#controls').isVisible()).toBe(false);
      await shots(page,id+'-call');
      await settings();
      await expect(page.locator(toggle)).toBeChecked();
      await page.locator(toggle).uncheck();
      await shots(page,id+'-settings');
      await close();
      await expect.poll(mode).toBe('none');
      await expect.poll(()=>shift.evaluate(n=>getComputedStyle(n).transform)).toBe('none');
      expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBe('off');
      await page.reload({waitUntil:'domcontentloaded'});
      await active();
      expect(await mode()).toBe('none');
      await settings();await page.locator(toggle).check();await close();
      await expect.poll(mode).toBe('video-breath');
      result.togglePersists=true;

      const expected=[],files=continuitySelfieFiles(id,'day');
      for(const file of files){
        const asset=await page.request.get(new URL('video-mode/'+file,url).href);
        expect(asset.ok()).toBe(true);
        expected.push(hash(await asset.body()));
      }
      for(let index=0;index<expected.length;index++){
        const offline=process.env.HANDHELD_VERIFY_OFFLINE==='1'&&files[index]===`selfies-v5/${id}/day-library.jpg`;
        if(offline){
          await expect.poll(()=>call.evaluate(async(_,file)=>{
            const url=new URL(file,document.baseURI);
            return (await caches.match(url))?.ok===true;
          },files[index]),{timeout:15000}).toBe(true);
          await context.setOffline(true);
        }
        let stamp;
        try{stamp=await self();}
        catch(error){
          console.error('photo review failed',id,files[index],{caption:await frame.locator('#caption').textContent().catch(()=>null)});
          throw error;
        }finally{if(offline)await context.setOffline(false);}
        expect(stamp).toBe(expected[index]);
        if(offline)result.libraryOffline=true;
        result.shots.push(stamp);
        await shots(page,id+'-selfie-'+(index+1));
        await frame.getByRole('button',{name:'Закрити фото',exact:true}).tap();
        // A peek opens before text-to-speech starts. Wait for the new
        // caption before idle; otherwise a still-queued caption can race
        // the next request while the browser is busy or going offline.
        await expect(frame.locator('#caption')).toContainText('Ось',{timeout:30000});
        await expect(frame.locator('#say button[type=submit]')).toBeEnabled({timeout:30000});
        await expect(call).toHaveAttribute('data-audio','idle',{timeout:30000});
        await frame.locator('#call').evaluate(()=>window.advancePhotoCooldown());
      }
      expect(new Set(result.shots).size).toBe(expected.length);
      if(process.env.HANDHELD_VERIFY_LOCATION==='1'){
        result.locationSelections=[];
        const cases=[
          ['Покажи селфі в бібліотеці','library'],
          ['Take a selfie by the window','window'],
          ['Pokaż selfie w parku','park'],
          // Every remaining case must skip the default next frame. This
          // catches a controller that ignores the location and just rotates.
          ['Скинь селфі з парку або біля вікна','window'],
          ['Send me a selfie not in the street','cafe'],
          ['Pokaż selfie nie w parku, tylko w bibliotece','library'],
        ];
        for(const [request,scene] of cases){
          const index=files.findIndex(file=>file.endsWith('/day-'+scene+'.jpg'));
          expect(index).toBeGreaterThanOrEqual(0);
          const digest=await self(request);
          expect(digest).toBe(expected[index]);
          result.locationSelections.push({scene,sha256:digest});
          await frame.getByRole('button',{name:'Закрити фото',exact:true}).tap();
          await expect(frame.locator('#caption')).toContainText('Ось',{timeout:30000});
          await expect(call).toHaveAttribute('data-audio','idle',{timeout:30000});
          await call.evaluate(()=>window.advancePhotoCooldown());
        }
      }
      if(process.env.HANDHELD_VERIFY_NEW_PHOTO_SCENES==='1'){
        result.newSceneSelections=[];
        const cases=[
          ['Покажи селфі на вечірній вулиці','dusk-street',false],
          ['Pokaż selfie w biurze','dusk-office',false],
          ['Take a selfie at the gym','dusk-gym',true],
          ['Покажи селфі в кафе','dusk-cafe',false],
          ['Pokaż selfie w kawiarni za dnia','day-cafe',false],
          ['Send me a selfie at the office, not in the gym','day-office',false],
        ];
        for(const [request,scene,offline] of cases){
          const file='selfies-v5/'+id+'/'+scene+'.jpg';
          const response=await page.request.get(new URL('video-mode/'+file,url));
          expect(response.ok()).toBe(true);
          const expectedHash=hash(await response.body());
          if(offline){
            await expect.poll(()=>call.evaluate(async(_,file)=>{
              const url=new URL(file,document.baseURI);
              return (await caches.match(url))?.ok===true;
            },file),{timeout:15000}).toBe(true);
            await context.setOffline(true);
          }
          let digest;
          try{
            expect(await call.evaluate(()=>navigator.onLine)).toBe(!offline);
            digest=await self(request);
          }finally{if(offline)await context.setOffline(false);}
          expect(digest).toBe(expectedHash);
          result.newSceneSelections.push({file,sha256:digest,offline});
          await frame.getByRole('button',{name:'Закрити фото',exact:true}).tap();
          await expect(frame.locator('#caption')).toContainText('Ось',{timeout:30000});
          await expect(call).toHaveAttribute('data-audio','idle',{timeout:30000});
          await call.evaluate(()=>window.advancePhotoCooldown());
        }
      }
      if(process.env.HANDHELD_VERIFY_LOCATION_REACTION==='1'&&id==='mira-1'){
        result.reactionsAfterPhotos=[];
        const reactions=[
          ['Мені сумно, я сьогодні дуже втомилася','empathy'],
          ['Нарешті вдалося! У мене чудова новина!','smile'],
        ];
        for(const [text,clip] of reactions){
          await expect(call).toHaveAttribute('data-audio','idle',{timeout:25000});
          await expect(call).toHaveAttribute('data-clip','listen',{timeout:25000});
          await expect(call).toHaveAttribute('data-motion-source','leonid-v4');
          const start=await call.evaluate(()=>window.reactionSmoke.length);
          await frame.locator('#surface').tap();
          await frame.getByRole('button',{name:'Написати',exact:true}).tap();
          await frame.getByRole('textbox',{name:'Твоя репліка'}).fill(text);
          await frame.getByRole('button',{name:'Надіслати',exact:true}).tap();
          await expect.poll(()=>call.evaluate(()=>window.reactionSmoke.length),{timeout:25000}).toBeGreaterThan(start);
          const mark=await call.evaluate((_,i)=>window.reactionSmoke[i],start);
          expect(mark).toMatchObject({portrait:id,clip,status:'visible',warmedFrame:true});
          expect(Number.isFinite(mark.ms)).toBe(true);
          await expect(call).toHaveAttribute('data-clip','listen',{timeout:25000});
          await expect(call.locator('video.film[data-front=true][data-ready=true]')).toBeVisible();
          result.reactionsAfterPhotos.push({clip,ms:mark.ms,warmedFrame:mark.warmedFrame,returnedToListen:true});
        }
      }
      return result;
    }finally{await context.close();}
  }

  summary.profiles.push(await profile('iPhone 13','mira-1'),await profile('iPhone SE','marko-3'));
  summary.profiles.push(await profile('iPhone SE','marko-3','reduce'));

  const hashes=new Set(),tiles=[];
  const assetContext=await browser.newContext();
  try{for(const id of faces){
    const data=[];
    for(const [i,file] of videoSelfieFiles(id).entries()){
      const asset=await assetContext.request.get(new URL('video-mode/'+file,url).href);
      expect(asset.ok()).toBe(true);
      const body=await asset.body(), meta=await sharp(body).metadata(),digest=hash(body);
      expect([meta.format,meta.width,meta.height]).toEqual(['jpeg',480,640]);
      expect(body.length).toBeLessThanOrEqual(videoSelfieMaxBytes);
      expect(hashes.has(digest)).toBe(false);hashes.add(digest);
      data.push({file,bytes:body.length,sha256:digest});
      tiles.push({input:await sharp(body).resize(144,192).toBuffer(),left:i*144,top:(faces.indexOf(id))*192});
    }
    summary.allSelfies[id]=data;
  }}finally{await assetContext.close();}
  await sharp({create:{width:144*videoSelfieScenes.length,height:192*faces.length,channels:3,background:'#191716'}}).composite(tiles).webp({quality:80}).toFile(path.join(out,'six-portraits.webp'));

  if(record)summary.recording=await recordVideoHandheld(browser,url,out);
  await writeFile(path.join(out,'browser.json'),JSON.stringify(summary,null,2)+'\n');
  console.log('video handheld: '+JSON.stringify(summary.profiles));
  return summary;
}

export async function recordVideoHandheld(browser,url,out=path.resolve(process.env.HANDHELD_REVIEW??'status/review/video-handheld')){
  await mkdir(out,{recursive:true});
  const context=await browser.newContext({...devices['iPhone 13'],viewport:{width:390,height:844},recordVideo:{dir:path.join(out,'raw'),size:{width:320,height:692}}});
  await context.addInitScript(()=>{
    if(location.pathname.endsWith('/video-mode/')){Date.prototype.getHours=()=>12;return;}
    localStorage.setItem('tykho:age','true');
    localStorage.setItem('tykho:avatar',JSON.stringify({gender:'female'}));
    localStorage.setItem('tykho:call-video-v1',JSON.stringify({enabled:true,faces:{female:'mira-1'}}));
  });
  let raw;
  const page=await context.newPage();
  try{
    await page.goto(new URL('?video=1',url).href);
    const f=page.frameLocator('iframe[data-call-video-frame]');
    await f.getByRole('button',{name:'Відповісти'}).tap();
    await expect(f.locator('#call')).toHaveAttribute('data-audio','idle',{timeout:25000});
    await expect(f.locator('#call')).toHaveAttribute('data-clip','listen',{timeout:15000});
    await f.locator('#video-camera-shift').evaluate(n=>{n.getAnimations()[0].currentTime=13_500;});
    await page.waitForTimeout(5700);
    raw=await page.video().path();
  }finally{await context.close();}
  const {stdout}=await ffmpeg('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',raw]);
  const start=Math.max(0,Number(stdout.trim())-5.45);
  await ffmpeg('ffmpeg',['-hide_banner','-loglevel','error','-y','-ss',String(start),'-i',raw,'-t','5',
    '-an','-vf','fps=24,scale=300:-2','-c:v','libvpx-vp9','-b:v','0','-crf','35','-pix_fmt','yuv420p',path.join(out,'handheld-5s.webm')]);
  return {seconds:5,source:'WebKit iPhone 13, normal speed, CSS clock placed at the start of a rare regrip'};
}
