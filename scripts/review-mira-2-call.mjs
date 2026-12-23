import {chromium,webkit,devices,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import sharp from 'sharp';
import {isDisabledCompanionAsset} from '../shared/companions.mjs';
const url=process.env.MIRA_CALL_URL||'http://127.0.0.1:4173/ai-companion-game/';
const root=resolve(process.env.MIRA_CALL_REVIEW||'status/review/mira-2-only');
const engine=process.env.MIRA_CALL_BROWSER||'chromium';
const browser=engine==='webkit'?await webkit.launch():await chromium.launch({
 executablePath:process.env.MIRA_CALL_CHROMIUM||undefined,
 args:['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required']
});
await mkdir(root,{recursive:true});
const receipts=[];
try{
 for(const device of ['iPhone 13','iPhone SE']){
  const ctx=await browser.newContext({...devices[device],locale:'uk-UA',permissions:engine==='chromium'?['microphone']:[]});
  const requests=[],faults=[];
  ctx.on('request',req=>requests.push(req.url()));
  await ctx.addInitScript(()=>{
   Date.prototype.getHours=()=>12;
   if(!location.pathname.includes('/video-mode/'))return;
   window.miraQA={pcm:[],micStarts:0};
   class Mic {
    start(){window.testRecognizer=this;window.miraQA.micStarts++;queueMicrotask(()=>this.onstart?.());}
    abort(){}
   }
   Object.defineProperty(window,'SpeechRecognition',{value:Mic});
   Object.defineProperty(window,'webkitSpeechRecognition',{value:Mic});
   const proto=window.AudioBufferSourceNode?.prototype;
   if(proto){
    const original=proto.start;
    proto.start=function(...args){
     const result=original.apply(this,args);
     if(this.buffer){
      const samples=this.buffer.getChannelData(0);let nonzero=0,max=0;
      for(const x of samples){if(Math.abs(x)>1e-5)nonzero++;max=Math.max(max,Math.abs(x));}
      window.miraQA.pcm.push({nonzero,max,sampleRate:this.buffer.sampleRate,context:this.context.state});
     }
     return result;
    };
   }
  });
  const pg=await ctx.newPage();pg.on('pageerror',e=>faults.push(e.message));
  await pg.goto(url,{waitUntil:'domcontentloaded'});
  await pg.locator('#entry-yes').tap();
  await expect(pg.locator('[data-persona]')).toHaveCount(1);
  await pg.locator('[data-persona=female]').tap();
  const iframe=pg.locator('iframe[data-call-video-frame]'),f=pg.frameLocator('iframe[data-call-video-frame]'),c=f.locator('#call');
  await expect(iframe).toHaveAttribute('src',/face=mira-2(?:&|$)/u);
  await expect(c).toHaveAttribute('data-portrait','mira-2');
  await f.getByRole('button',{name:'Відповісти'}).tap();
  await expect(c).toHaveAttribute('data-audio','playing',{timeout:30000});
  await expect(c).toHaveAttribute('data-audio','idle',{timeout:30000});
  await expect(c).toHaveAttribute('data-mic','listening');
  // Recognition backend fixture: this validates the application's actual microphone event path,
  // not native acoustic recognition or a physical phone.
  let capture=null;
  if(engine==='chromium'){
   capture=await f.locator('body').evaluate(async()=>{
    const stream=await navigator.mediaDevices.getUserMedia({audio:true});
    const track=stream.getAudioTracks()[0];const state=track.readyState;
    track.stop();return {tracks:1,readyState:state,synthetic:true};
   });
   expect(capture.readyState).toBe('live');
  }
  const old=await f.locator('body').evaluate(()=>window.miraQA.pcm.length);
  await f.locator('body').evaluate(()=>{
    const result=Object.assign([{transcript:'Я втомилася.'}],{isFinal:true});
    window.testRecognizer.onresult({resultIndex:0,results:[result]});
  });
  await expect(c).toHaveAttribute('data-clip','rich-mira-tired-01',{timeout:25000});
  await expect(c).toHaveAttribute('data-audio','playing',{timeout:15000});
  await expect(c).toHaveAttribute('data-reply','cached');
  await expect(f.locator('#caption')).toBeVisible();
  const caption=await f.locator('#caption').textContent();
  expect(caption.trim().length).toBeGreaterThan(10);
  const output=await f.locator('body').evaluate(()=>window.miraQA.pcm.at(-1));
  expect(await f.locator('body').evaluate(()=>window.miraQA.pcm.length)).toBeGreaterThan(old);
  expect(output.nonzero).toBeGreaterThan(1000);expect(output.context).toBe('running');
  const film=f.locator('.film[data-front=true][data-ready=true]').first();
  // The actual displayed mouth crop is approximately x=.5, y=.33 on both phone portraits.
  // Sample multiple real frames so a held mouth shape at one phase cannot create a false failure.
  const sample=async()=>{
    const img=await pg.screenshot({scale:'css'});
    const pixels=await sharp(img).resize(160,280,{fit:'fill'}).extract({left:66,top:84,width:28,height:20}).removeAlpha().raw().toBuffer();
    const time=await film.evaluate(n=>n.currentTime??null);
    return {pixels,time,img};
  };
  const a=await sample();let b=a,movingPixels=0;
  for(let i=0;i<5;i++){
    await pg.waitForTimeout(140);const next=await sample();let changed=0;
    for(let n=0;n<a.pixels.length;n+=3)if([0,1,2].some(c=>Math.abs(a.pixels[n+c]-next.pixels[n+c])>4))changed++;
    if(changed>movingPixels){movingPixels=changed;b=next;}
  }
  expect(movingPixels).toBeGreaterThan(15);
  await sharp(b.img).webp({quality:90}).toFile(resolve(root,device.replaceAll(' ','-')+'-call.webp'));
  await expect(c).toHaveAttribute('data-audio','idle',{timeout:20000});
  await f.locator('#surface').tap();
  await f.getByRole('button',{name:'Налаштування гри'}).tap();
  await expect(pg.locator('[data-call-video-face],[data-call-video-companion],[data-call-video-option]')).toHaveCount(0);
  await expect(f.locator('#pc')).toBeHidden();
  await pg.locator('[data-call-video-settings]').getByRole('button',{name:'Закрити'}).tap();
  expect(requests.filter(x=>isDisabledCompanionAsset(new URL(x).pathname))).toEqual([]);
  expect(faults).toEqual([]);
  receipts.push({device,browser:browser.version(),portrait:'mira-2',microphoneCapture:capture,recognitionFixture:true,caption,pcm:output,movingPixels,videoTime:[a.time,b.time],disabledRequests:0});
  await ctx.close();
 }
 for(const id of ['mira-1','mira-3','marko-1','marko-2','marko-3']){
  const r=await fetch(new URL('video-mode/portraits/'+id+'.webp',url));
  expect(r.status).toBe(404);
 }
 await writeFile(resolve(root,'checks.json'),JSON.stringify({url,physicalDevice:false,receipts},null,2)+'\n');
 console.log(JSON.stringify(receipts,null,2));
}finally{await browser.close();}
