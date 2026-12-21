import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium,devices,webkit} from '@playwright/test';

const [before,after,output='graphics-v2-results']=process.argv.slice(2);
assert(before&&after,'Usage: node review.mjs <before URL> <after URL> [output]');
const engineName=process.env.GRAPHICS_ENGINE??'webkit';
const engine={webkit,chromium}[engineName];
assert(engine,'Use webkit or chromium');
const browser=await engine.launch({executablePath:process.env.GRAPHICS_BROWSER||undefined,
 ...(engineName==='chromium'?{args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']}:{}),
});
const folder=resolve(output),rows=[];
const still=process.env.GRAPHICS_ROOM==='still';
const profiles=process.env.GRAPHICS_PROFILE?[process.env.GRAPHICS_PROFILE]:['iPhone SE','iPhone 13'];
const builds=[['before',before],['after',after]].filter(([build])=>!process.env.GRAPHICS_BUILD||process.env.GRAPHICS_BUILD===build);
assert(builds.length,'Use before or after in GRAPHICS_BUILD');
await mkdir(folder,{recursive:true});
try{
 for(const profile of profiles){
  for(const [gender,cast] of [['female','mira'],['male','marko']]){
   for(const [hour,time] of [[12,'day'],[20,'evening']]){
    for(const [build,origin] of builds){
     const page=await browser.newPage({...devices[profile],locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
     const errors=[];
     page.on('pageerror',error=>errors.push(String(error)));
     page.on('console',message=>{if(message.type()==='error'&&/WebGL|shader|THREE/i.test(message.text()))errors.push(message.text())});
     try{
      await page.addInitScript(({hour,gender,still})=>{
       Date.prototype.getHours=()=>hour;
       localStorage.setItem('tykho:call-output',JSON.stringify({volume:65,muted:false,subtitles:false}));
       if(still)localStorage.setItem('tykho:call-room:'+gender,'default');
      },{hour,gender,still});
      await page.goto(new URL('?video=0',origin).href);
      await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
      await page.locator('[data-persona="'+gender+'"]').tap();
      const stage=page.locator('main[data-call-screen=active] [data-avatar-variant=rb][data-avatar-ready=true]');
      await stage.locator('canvas').first().waitFor({state:'visible',timeout:45_000});
      assert.equal(await page.getByText('Модель Rocketbox поки недоступна',{exact:true}).count(),0);
      const room=still?cast:cast+(gender==='female'?'-kitchen':'-loggia');
      assert.equal(await stage.getAttribute('data-call-backdrop'),room+'-'+time);
      if(!still)await stage.and(page.locator('[data-call-handheld=true]')).waitFor({state:'visible',timeout:30_000});
      await stage.locator('img.talking-head-room').evaluate(img=>img.decode());
      // Capture the same early listening/camera phase, before the held-camera
      // story can change the framing. Leave screenshots outside frame timing.
      const key=[profile.replace('iPhone ','').toLowerCase(),cast,time,build].join('-');
      await page.waitForTimeout(1450);
      await stage.screenshot({path:resolve(folder,key+'.png'),scale:'css'});
      await page.waitForTimeout(5350);
      const measured=await stage.evaluate(async stage=>{
       const canvas=stage.querySelector('canvas'),room=stage.querySelector('img.talking-head-room');
       const start=performance.now(),frames=canvas.__callRenderedFrames;
       const filter=getComputedStyle(room).filter,faceFilter=getComputedStyle(canvas).filter;
       const bucket=[];
       for(let mark=1;mark<=3;mark++){
        await new Promise(resolve=>setTimeout(resolve,Math.max(0,start+mark*3000-performance.now())));
        const n=canvas.__callRenderedFrames-frames;
        bucket.push({elapsedMs:performance.now()-start,frames:n});
       }
       if(!stage.isConnected||document.hidden||canvas!==stage.querySelector('canvas'))throw Error('Call canvas did not remain visible');
       const end=bucket.at(-1);
       return {fps:1000*end.frames/end.elapsedMs,bucket,filter,faceFilter,
        render:canvas.__callRenderMetrics,backingSize:[canvas.width,canvas.height],cssSize:[canvas.clientWidth,canvas.clientHeight],dpr:devicePixelRatio};
      });
      assert(measured.fps>0,'Expected actual renders, not empty requestAnimationFrame ticks');
      assert.equal(measured.faceFilter,'none');
      if(build==='after')assert.match(measured.filter,/blur\([3-8](?:\.\d+)?px\)/);
      if(build==='after'&&time==='evening')assert.match(measured.filter,/sepia\(0\.14\)/);
      assert.deepEqual(errors,[]);
      const row={key,engine:engineName,profile,cast,time,build,room,...measured};
      rows.push(row);
      console.log(JSON.stringify(row));
      await writeFile(resolve(folder,'results.json'),JSON.stringify({engine:engineName,browser:browser.version(),physicalDevice:false,rows},null,2)+'\n');
     }finally{await page.close()}
    }
   }
  }
 }
 if(!process.env.GRAPHICS_OBSERVE)assert(rows.filter(r=>r.profile==='iPhone SE'&&r.build==='after').every(r=>r.fps>=30),'One or more SE runs missed 30 FPS');
}finally{await browser.close()}
