import {chromium, devices, expect, webkit} from '@playwright/test';
import {createHash} from 'node:crypto';
import strict from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const [url, outArg, profile='iphone']=process.argv.slice(2);
strict(url&&outArg&&['iphone','android-profile','android-os'].includes(profile));
const out=resolve(outArg);
await mkdir(out,{recursive:true});
const os=profile==='android-os';
const android=os?(await (await import('playwright'))._android.devices()).find(d=>d.serial().startsWith('emulator-')):null;
if(os)strict(android,'Booted Android SDK emulator required');
const onDevice=os?await android.launchBrowser({pkg:'com.android.chrome',viewport:null,hasTouch:true,locale:'uk-UA'}):null;
const sdk=os?String(await android.shell('getprop ro.build.version.sdk')).trim():null;
const browser=os?null:profile==='iphone'?await webkit.launch({
 executablePath:process.env.VIDEO_MODE_WEBKIT_EXECUTABLE,
}):await chromium.launch({
 executablePath:process.env.VIDEO_MODE_CHROMIUM,
 args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
});
const faces=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'];
const hash=x=>createHash('sha256').update(x).digest('hex');
const rows=[];
function installFixture(ctx){
 return ctx.addInitScript(()=>{
  Date.prototype.getHours=()=>12;
  if(window.parent===window){localStorage.removeItem('tykho:age');localStorage.removeItem('tykho:avatar');localStorage.removeItem('tykho:call-video-v1');return;}
  class ReadyRecognizer{start(){queueMicrotask(()=>this.onstart?.());}abort(){}}
  Object.defineProperty(window,'SpeechRecognition',{value:ReadyRecognizer,configurable:true});
  Object.defineProperty(window,'webkitSpeechRecognition',{value:ReadyRecognizer,configurable:true});
 });
}
try{
 // Chrome on Android already opens a tab via the launch intent. Reuse it:
 // repeated CDP Target.createTarget has failed on the emulator's Chrome 113.
 const androidPage=os?(onDevice.pages()[0]??await onDevice.waitForEvent('page',{timeout:15000})):null;
 if(os)await installFixture(onDevice);
 for(const [idx,id] of faces.entries()){
  const ctx=onDevice??await browser.newContext({...devices[profile==='iphone'?'iPhone 13':'Pixel 7'],locale:'uk-UA',serviceWorkers:'block'});
  if(!os)await installFixture(ctx);
  const page=androidPage??await ctx.newPage();
  const old=[],errors=[],responses=new Map(),failed=[];
  const hooks={
   request(req){
    const path=new URL(req.url()).pathname;
    if(/\/video-mode\/(?:portraits\/|media-r[56]|media-mobile-)/.test(path))old.push(path);
   },
   response(resp){
    const path=new URL(resp.url()).pathname;
    if(resp.ok()&&path.includes(`/neural-packs/v8/${id}/`))responses.set(path,resp.body());
   },
   pageerror(error){errors.push(String(error));},
   requestfailed(request){failed.push({path:new URL(request.url()).pathname,error:request.failure()?.errorText});},
  };
  for(const [event,listener] of Object.entries(hooks))page.on(event,listener);
  try{
   const shot=async name=>{
     const path=resolve(out,`${profile}-${name}.png`);
     if(os)await android.screenshot({path});else await page.screenshot({path});
   };
   await page.goto(url,{waitUntil:'domcontentloaded'});
   await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
   const choices=page.locator('button[data-video-portrait]');
   await expect(choices).toHaveCount(6);
   for(const face of faces){
    // Each portrait is verified after the browser resolves the full image URL.
    const choice=page.locator(`button[data-video-portrait="${face}"] img`);
    strict((await choice.getAttribute('src'))?.endsWith('/video-mode/portraits-v8/'+face+'.webp'));
    await expect.poll(()=>choice.evaluate(el=>el.complete&&el.naturalWidth===540),{timeout:8000}).toBe(true);
   }
   if(idx===0)await shot('00-choices');
   await page.locator(`button[data-video-portrait="${id}"]`).tap();
   const host=page.locator('iframe[data-call-video-frame]');
   await expect(host).toHaveAttribute('src',/\/video-mode\/v8\.html\?/);
   const frame=page.frameLocator('iframe[data-call-video-frame]'),call=frame.locator('#call');
   await expect(call).toHaveAttribute('data-screen','incoming',{timeout:15000});
   await expect(call).toHaveAttribute('data-portrait',id);
   const poster=frame.locator('#poster');
   const expectedPoster='/video-mode/portraits-v8/'+id+'.webp';
   const readPoster=()=>poster.evaluate(el=>({src:el.currentSrc||el.src,width:el.naturalWidth,height:el.naturalHeight,complete:el.complete}));
   let posterData;
   try{
   await expect(poster).toHaveAttribute('src',new RegExp(expectedPoster.replace('.webp','\\.webp')+'$'),{timeout:15000});
    await expect.poll(async()=>{posterData=await readPoster();return posterData;},{
     timeout:15000,message:'The incoming call must show the exact decoded 540×960 V8 portrait',
    }).toMatchObject({width:540,height:960,complete:true});
    strict(new URL(posterData.src).pathname.endsWith(expectedPoster));
   }catch(error){
    await shot('failed-'+id+'-incoming').catch(()=>{});
    await writeFile(resolve(out,profile+'-'+id+'-incoming-failure.json'),JSON.stringify({poster:posterData,failed,errors,host:await page.url(),frames:page.frames().map(f=>f.url())},null,2));
    throw error;
   }
   if(idx===0)await shot('01-incoming');
   await frame.locator('#answer').tap();
   await expect(call).toHaveAttribute('data-screen','active');
   await expect(call.locator('button:visible')).toHaveCount(2);
   await expect(call).toHaveAttribute('data-clip','listen',{timeout:18000});
   const front=call.locator('.film[data-front=true][data-ready=true]');
   await expect(front).toHaveCount(1);
   const begin=await front.evaluate(v=>({t:v.currentTime,w:v.videoWidth,h:v.videoHeight}));
   await expect.poll(()=>front.evaluate(v=>v.currentTime),{timeout:4000}).toBeGreaterThan(begin.t+.2);
   strict(begin.w>=540&&begin.w*16===begin.h*9);
   await shot(`02-${id}-listen`);
   const manifestEntry=[...responses].find(([p])=>p.endsWith('/manifest.json'));
   strict(manifestEntry,'Signed V8 manifest missing');
   const [key,body]=manifestEntry;
   const data=JSON.parse(await body);
   strict.equal(data.version,8);
   strict.equal(data.portraitId,id);
   strict.equal(data.phrases.length,0,'This is only the silent-source review, not speech QA');
   const listenKey=key.replace(/manifest\.json$/,data.assets.listen.file);
   const verified=hash(await responses.get(listenKey));
   strict.equal(verified,data.assets.listen.sha256);
   // Android reuses one browser context for all six portraits. Restore the
   // saved output setting so the next call starts from the same unmuted state.
   const mute=frame.locator('#mute');
   await expect(mute).toHaveAttribute('aria-pressed','false');
   await mute.tap();
   await expect(mute).toHaveAttribute('aria-pressed','true');
   await mute.tap();
   await expect(mute).toHaveAttribute('aria-pressed','false');
   await frame.locator('#end').tap();
   await expect(call).toHaveAttribute('data-screen','ended');
   if(idx===0)await shot('03-ended');
   strict.deepEqual(old,[]);
   strict.deepEqual(errors,[]);
   rows.push({id,pixels:[begin.w,begin.h],sameFace:true,listen:verified,activeButtons:2,ended:true,oldMediaRequests:0,voicedLipsyncVerified:false});
   await writeFile(resolve(out,`${profile}-states.json`),JSON.stringify({profile,physicalDevice:false,androidOS:os,...(os?{serial:android.serial(),sdk}:{}),source:'silent V8 states; speech not tested',rows},null,2)+'\n');
   console.log(JSON.stringify(rows.at(-1)));
  }finally{
   for(const [event,listener] of Object.entries(hooks))page.off(event,listener);
   if(!os)await ctx.close();
  }
 }
}finally{if(os){await onDevice.close();await android.close();}else await browser.close();}
