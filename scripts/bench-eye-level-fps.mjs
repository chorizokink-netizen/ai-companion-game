import {chromium,devices,expect} from '@playwright/test';import {writeFile} from 'node:fs/promises';
const b=await chromium.launch({executablePath:process.env.CHROMIUM_BIN,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']});
try {
 const p=await b.newPage({...devices['iPhone SE'],viewport:{width:375,height:667},deviceScaleFactor:1,locale:'uk-UA',serviceWorkers:'block'});
 await p.addInitScript(()=>{Date.prototype.getHours=()=>12;localStorage.setItem('tykho:call-output',JSON.stringify({volume:0,muted:true,subtitles:false}));window.__portraitProfileSettings={handheldProbe:true};});
 await p.goto(process.env.REVIEW_URL||'http://127.0.0.1:4276/',{waitUntil:'domcontentloaded'});await p.getByRole('button',{name:'Мені є 18',exact:true}).tap();await p.getByRole('button',{name:'Міра',exact:true}).tap();
 const c=p.locator('[data-avatar-variant=rb][data-avatar-ready=true] canvas');await expect(c).toBeVisible({timeout:60000});
 await expect.poll(()=>c.evaluate(x=>x.__callHandheld?.roomReady),{timeout:60000}).toBe(true);
 const data=await c.evaluate(async canvas=>{
  const windows=[];await new Promise(r=>setTimeout(r,1500));
  for (const [scenario,at] of [['grip',2.2],['distance',4.7],['walk',2.9],['show',2.0]]){
   const start=performance.now(), n=canvas.__callRenderedFrames;
   window.__portraitProfileSettings.handheldScenario=scenario;
   Object.defineProperty(window.__portraitProfileSettings,'handheldAt',{configurable:true,get(){return at+(performance.now()-start)/1000;}});
   await new Promise(r=>setTimeout(r,3000));
   const ms=performance.now()-start, frames=canvas.__callRenderedFrames-n;windows.push({scenario,ms,frames,fps:1000*frames/ms,dpr:canvas.__callRenderMetrics?.dpr});
  }
  return windows;
 });
 console.log(JSON.stringify(data));await writeFile(process.env.OUT,JSON.stringify(data,null,2)+'\n');
}finally{await b.close()}
