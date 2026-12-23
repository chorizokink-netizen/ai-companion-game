import {webkit, devices} from '@playwright/test';
import {spawn} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/';
const profile=process.env.REVIEW_FPS_DEVICE||'iPhone 13';
if(!devices[profile])throw Error('Unknown Playwright device: '+profile);
const warmupMs=Number(process.env.REVIEW_FPS_WARMUP_MS||5000);
if(!Number.isFinite(warmupMs)||warmupMs<2000)throw Error('Use at least a 2000 ms warm-up');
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
 const page=await browser.newPage({...devices[profile],locale:'uk-UA',...(process.env.REVIEW_FPS_VIEWPORT==='browser'?{}:{viewport:{width:390,height:844}}),serviceWorkers:'block'});
 const errors=[];

 page.on('pageerror',error=>errors.push(String(error)));
 page.on('console',message=>{
  if(message.type()==='error'&&/WebGL|shader|THREE/i.test(message.text()))errors.push(message.text());
 });
 await page.addInitScript(()=>{
  // Count draws to the canvas back buffer, not empty RAFs or offscreen passes.
  const perf=window.__reviewFrames={active:false,canvas:null,draws:0,gl:null};
  for(const name of ['WebGLRenderingContext','WebGL2RenderingContext']){
    const prototype=window[name]?.prototype;
    if(!prototype)continue;
    const framebuffers=new WeakMap();
    const bind=prototype.bindFramebuffer;
    prototype.bindFramebuffer=function(target,object){
      if(target===this.FRAMEBUFFER||target===this.DRAW_FRAMEBUFFER)framebuffers.set(this,object);
      return bind.call(this,target,object);
    };
    for(const method of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
      if(!prototype[method])continue;
      const draw=prototype[method];
      prototype[method]=function(...args){
        if(perf.active&&this.canvas===perf.canvas&&!framebuffers.get(this)){
          perf.draws++;perf.gl=this;
        }
        return draw.apply(this,args);
      };
    }
  }
 });
 await page.goto(new URL("?video=0",url).href);
 const button=name=>page.getByRole('button',{name,exact:true});
 await button('Мені є 18').click();
 await button('Обрати стиль').click();
 await button('Увійти до кімнати').click();
 if(await button('Пропустити').isVisible())await button('Пропустити').click();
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
    perf.canvas=canvas;perf.draws=0;perf.active=true;
    const t0=performance.now();
    const frames=[];
    let observed=0;
    try{
      await new Promise((resolve,reject)=>{
        const watchdog=setTimeout(()=>reject(Error('WebKit did not schedule visible render frames in time')),sampleMs+5000);
        const tick=()=>{
          try{guard()}catch(e){clearTimeout(watchdog);reject(e);return}
          const now=performance.now();
          if(perf.draws>observed){frames.push(now);observed=perf.draws;}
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
    const windows=Array.from({length:Math.floor(sampleMs/3000)},(_,i)=>
      frames.filter(t=>t>=t0+i*3000&&t<t0+(i+1)*3000).length/3);
    return {
      submittedFrameTicks:frames.length,
      rawScreenDrawCalls:perf.draws,
      durationMs:Math.round(durationMs),
      framesPerSecond:round(1000*frames.length/durationMs),
      min3SecondFps:round(Math.min(...windows)),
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
  browser:`Playwright WebKit ${browser.version()}, ${profile} viewport emulation`,
  host:`${process.platform} ${process.arch}`,
  renderingEnvironment:{
    forcedMesaSoftware:process.env.LIBGL_ALWAYS_SOFTWARE==='1',
    mesaGalliumDriver:process.env.GALLIUM_DRIVER||null,
    mesaThreadLimit:process.env.LP_NUM_THREADS||null,
    linuxDriDevicePresent:process.platform==='linux'?existsSync('/dev/dri'):null,
    reportedRendererCanBeMasked:true,
  },
  methodology:'Foreground scene. Wall-clock rate of requestAnimationFrame ticks containing at least one WebGL draw to the canvas. Measures WebGL submissions, not presentation timestamps or iPhone hardware.',
  warmupMs,
  sampleMs,
  targetFps:30,
  allScenesAtTarget:scenes.every(scene=>scene.framesPerSecond>=30),
  allThreeSecondWindowsAtTarget:scenes.every(scene=>scene.min3SecondFps>=30),
  physicalIPhoneVerified:false,
  scenes,
 };
 if(process.env.REVIEW_FPS_OUT)await writeFile(process.env.REVIEW_FPS_OUT,JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result,null,2));
 if(process.env.REVIEW_FPS_ENFORCE==='1'&&(!result.allScenesAtTarget||!result.allThreeSecondWindowsAtTarget))process.exitCode=1;
}finally{await browser?.close();server?.kill();}
