import {webkit, devices} from '@playwright/test';
import {spawn} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/';
const warmupMs=2000;
// Build first; install Playwright WebKit with npx playwright install webkit.
const sampleMs=Number(process.env.REVIEW_FPS_SAMPLE_MS||9000);
if(!Number.isFinite(sampleMs)||sampleMs<5000)throw Error('Use at least a 5000 ms FPS sample');
let server,browser;
const stages=[
  ['room','Міра вдома'],
  ['movie','Вечір кіно'],
  ['cook','Готуємо разом'],
  ['paint','Час малювати'],
  ['game','Настільна гра'],
  ['tea','Чай біля вікна'],
];
const live=await (async()=>{
 if(process.env.REVIEW_URL)return true;
 server=spawn(process.execPath,['scripts/review-server.mjs'],{stdio:['ignore','ignore','inherit']});
 for(let i=0;i<80;i++){
   try{if((await fetch(url)).ok)return true}catch{}
   await new Promise(resolve=>setTimeout(resolve,150));
 }
 return false;
})();
try{
 if(!live)throw Error('Production review site unavailable; run npm run build first');
 browser=await webkit.launch({
  ...(process.env.WEBKIT_BIN?{executablePath:process.env.WEBKIT_BIN}:{}),
 });
 const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},serviceWorkers:'block'});
 const errors=[];
 page.on('pageerror',error=>errors.push(String(error)));
 await page.addInitScript(()=>{
  // Count scene submissions, not idle RAFs. Three clears its color buffer once per render.
  window.__reviewFrames={active:false,canvas:null,clears:0,gl:null};
  for(const name of ['WebGLRenderingContext','WebGL2RenderingContext']){
    const prototype=window[name]?.prototype;
    if(!prototype)continue;
    const original=prototype.clear;
    prototype.clear=function(mask){
      const perf=window.__reviewFrames;
      if(perf.active&&this.canvas===perf.canvas&&(mask&this.COLOR_BUFFER_BIT)){
        perf.clears++;
        perf.gl=this;
      }
      return original.call(this,mask);
    };
  }
 });
 await page.goto(url);
 const button=name=>page.getByRole('button',{name,exact:true});
 await button('Мені є 18').click();
 await button('Обрати стиль').click();
 await button('Увійти до кімнати').click();
 const scenes=[];
 for(const [id,title] of stages){
  if(id!=='room'){
    await button('Разом').click();
    await page.getByRole('button',{name:new RegExp(title)}).click();
  }
  await page.getByRole('heading',{name:title,exact:true}).waitFor();
  await page.locator('.companion-canvas[data-scene-ready="true"] canvas').waitFor({state:'visible',timeout:45000});
  const result=await page.evaluate(async({sampleMs,warmupMs})=>{
    const canvas=document.querySelector('.companion-canvas[data-scene-ready="true"] canvas');
    const perf=window.__reviewFrames;
    const guard=()=>{
      if(document.visibilityState!=='visible'||canvas!==document.querySelector('.companion-canvas[data-scene-ready="true"] canvas'))throw Error('Scene not visible and ready throughout sample');
      const box=canvas.getBoundingClientRect();
      if(box.width<250||box.height<180||box.bottom<=0||box.top>=innerHeight)throw Error('Canvas outside visible mobile viewport');
    };
    guard();
    await new Promise(resolve=>setTimeout(resolve,warmupMs));
    perf.canvas=canvas;perf.clears=0;perf.active=true;
    const t0=performance.now();
    const frames=[];
    let observed=0;
    try{
      await new Promise((resolve,reject)=>{
        const watchdog=setTimeout(()=>reject(Error('WebKit did not schedule visible render frames in time')),sampleMs+5000);
        const tick=()=>{
          try{guard()}catch(e){clearTimeout(watchdog);reject(e);return}
          const now=performance.now();
          if(perf.clears>observed){frames.push(now);observed=perf.clears;}
          if(now-t0>=sampleMs){clearTimeout(watchdog);resolve();return}
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    }finally{perf.active=false;}
    const durationMs=performance.now()-t0;
    if(!frames.length||!perf.gl)throw Error('No WebGL frames submitted');
    const gl=perf.gl;
    const extension=gl.getExtension('WEBGL_debug_renderer_info');
    const deltas=frames.slice(1).map((t,i)=>t-frames[i]).sort((a,b)=>a-b);
    const round=n=>Math.round(n*100)/100;
    return {
      submittedFrameTicks:frames.length,
      rawColorClears:perf.clears,
      durationMs:Math.round(durationMs),
      framesPerSecond:round(1000*frames.length/durationMs),
      p95FrameMs:deltas.length?round(deltas[Math.ceil(deltas.length*.95)-1]):null,
      over33msIntervals:deltas.filter(ms=>ms>1000/30).length,
      backingSize:[canvas.width,canvas.height],
      cssSize:[canvas.clientWidth,canvas.clientHeight],
      viewport:[innerWidth,innerHeight],devicePixelRatio,
      reportedRenderer:extension?gl.getParameter(extension.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),
      antialias:gl.getContextAttributes()?.antialias??null,
      webglVersion:gl.getParameter(gl.VERSION),
    };
  },{sampleMs,warmupMs});
  if(errors.length)throw Error(errors.join('\n'));
  scenes.push({id,...result});
  console.log(id,JSON.stringify(result));
  if(id!=='room')await button('Повернутися до кімнати').click();
 }
 const result={
  source:url,
  browser:`Playwright WebKit ${browser.version()}, iPhone 13 viewport emulation`,
  host:`${process.platform} ${process.arch}`,
  renderingEnvironment:{
    forcedMesaSoftware:process.env.LIBGL_ALWAYS_SOFTWARE==='1',
    mesaGalliumDriver:process.env.GALLIUM_DRIVER||null,
    linuxDriDevicePresent:process.platform==='linux'?existsSync('/dev/dri'):null,
    reportedRendererCanBeMasked:true,
  },
  methodology:'Foreground scene, 2 s warm-up. Wall-clock rate of requestAnimationFrame ticks containing at least one WebGL color-buffer clear. Measures WebGL submissions, not presentation timestamps or iPhone hardware.',
  sampleMs,
  targetFps:30,
  allScenesAtTarget:scenes.every(scene=>scene.framesPerSecond>=30),
  physicalIPhoneVerified:false,
  scenes,
 };
 if(process.env.REVIEW_FPS_OUT)await writeFile(process.env.REVIEW_FPS_OUT,JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result,null,2));
 if(process.env.REVIEW_FPS_ENFORCE==='1'&&!result.allScenesAtTarget)process.exitCode=1;
}finally{await browser?.close();server?.kill();}
