/** A/B actual Rocketbox calls at a matched viewport, in foreground SE WebKit. */
import assert from 'node:assert/strict';
import {writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {devices,webkit} from '@playwright/test';

const [url,output,executablePath]=process.argv.slice(2);
assert(url&&output,'Usage: script <review URL> <output dir> [WPE MiniBrowser]');
await mkdir(output,{recursive:true});
const profile=process.env.ROCKETBOX_REVIEW_PROFILE??'iPhone SE';
assert(devices[profile],'Unknown device profile: '+profile);
const browser=await webkit.launch(executablePath?{executablePath}:{});
const receipts=[];
try{
 for(const [cast,button] of [['mira','Міра'],['marko','Марко']]){
  const expectedSize=Number(process.env.ROCKETBOX_HEAD_SIZE??2048);
  const context=await browser.newContext({...devices[profile],locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'allow'});
  const page=await context.newPage();
  const errors=[],assetRequests=[];
  try{
   page.on('pageerror',err=>errors.push(String(err)));
   page.on('console',msg=>{if(msg.type()==='error'&&/WebGL|shader|THREE|KTX|meshopt/i.test(msg.text()))errors.push(msg.text());});
   page.on('response',r=>{if(/avatars\/(?:mira|marko)-rb\.glb|handheld-rooms.+\.glb/i.test(r.url()))assetRequests.push([r.status(),r.url()]);});
   await page.addInitScript(()=>{
    Date.prototype.getHours=()=>12;
    const glQA=window.__rocketboxTextureQA={screenDraws:0,textureSizes:[]};
    for(const kind of ['WebGLRenderingContext','WebGL2RenderingContext']){
     const p=globalThis[kind]?.prototype;if(!p)continue;
     const b=p.bindFramebuffer;
     if(b)p.bindFramebuffer=function(target,resource){
      if(target===this.DRAW_FRAMEBUFFER||target===this.FRAMEBUFFER)this.rbScreen=!resource;
      return b.call(this,target,resource);
     };
     const draw=p.drawElements;
     if(draw)p.drawElements=function(...args){
      if(this.rbScreen!==false&&this.canvas===glQA.canvas)glQA.screenDraws++;
      return draw.apply(this,args);
     };
     for(const [method,li,wi,hi] of [['compressedTexImage2D',1,3,4],['compressedTexSubImage2D',1,4,5],['texImage2D',1,3,4],['texSubImage2D',1,4,5],['texStorage2D',null,3,4]]){
      const f=p[method];if(!f)continue;
      p[method]=function(...args){
       const w=args[wi],h=args[hi];
       if((li===null||args[li]===0)&&Number.isInteger(w)&&w===h&&w>=512)
        glQA.textureSizes.push([method,w,h,args[2]]);
       return f.apply(this,args);
      };
     }
    }
   });
   assert((await page.goto(url,{waitUntil:'domcontentloaded'}))?.ok());
   await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
   await page.getByRole('button',{name:button,exact:true}).tap();
   const canvas=page.locator('main[data-call-screen=active] .companion-canvas[data-avatar-ready=true] canvas').first();
   await canvas.waitFor({state:'visible',timeout:40_000});
   await page.waitForTimeout(3000);
   const sampling=await canvas.evaluate(async(el)=>{
    const qa=window.__rocketboxTextureQA;
    qa.canvas=el;
    const start=performance.now(),delays=[];
    let previous=start,last=qa.screenDraws;
    while(performance.now()-start<5500){
     await new Promise(r=>requestAnimationFrame(r));
     const now=performance.now(),count=qa.screenDraws;
     if(count>last){delays.push(now-previous);previous=now;last=count;}
     if(!el.isConnected||document.hidden)throw Error('Rocketbox stopped rendering during sample');
    }
    const durationMs=performance.now()-start;
    delays.sort((a,b)=>a-b);
    return {durationMs,frames:delays.length,fps:1000*delays.length/durationMs,
      p95FrameMs:delays[Math.ceil(delays.length*.95)-1]??null,
      backingSize:[el.width,el.height],viewport:[innerWidth,innerHeight],textureSizes:qa.textureSizes};
   });
   assert(sampling.frames>0);
   assert(sampling.textureSizes.filter(([method,w])=>method!=='texStorage2D'&&w===expectedSize).length>=2,JSON.stringify(sampling));
   assert(assetRequests.some(([code,resource])=>code===200&&resource.includes('/'+cast+'-rb.glb')));
   assert.deepEqual(errors,[]);
   assert.equal(await page.getByText('Модель Rocketbox поки недоступна',{exact:true}).count(),0);
   await page.screenshot({path:resolve(output,cast+'.png'),scale:'css'});
   const receipt={cast,engine:browser.version(),viewportProfile:profile+' (emulation)',physicalDevice:false,assetRequests,errors,...sampling};
   receipts.push(receipt);
   console.log(JSON.stringify(receipt));
  }finally{await context.close();}
 }
}finally{await browser.close();await writeFile(resolve(output,'receipts.json'),JSON.stringify(receipts,null,2)+'\n');}
