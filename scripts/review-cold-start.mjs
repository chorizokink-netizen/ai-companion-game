import {devices,webkit,expect} from '@playwright/test';
const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/';
const samples=Number(process.env.REVIEW_SAMPLES||3);
const browser=await webkit.launch();
const results=[];
try {
  for(let i=0;i<samples;i++){
    const context=await browser.newContext({...devices['iPhone SE'],locale:'uk-UA'});
    const page=await context.newPage();
    const errors=[],models=new Set();
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    page.on('pageerror',e=>errors.push(String(e)));
    page.on('request',req=>{const path=new URL(req.url()).pathname;if(path.endsWith('.glb'))models.add(path.split('/').at(-1))});
    // Consent only; no saved avatar, cache or prior visit. Exercise the normal editor.
    await page.addInitScript(()=>{
      localStorage.setItem('tykho:age','true');
      new MutationObserver((_,obs)=>{
        const canvas=document.querySelector('.companion-canvas[data-scene-ready=true] canvas');
        if(canvas){
          obs.disconnect();
          requestAnimationFrame(()=>requestAnimationFrame(()=>{
            window.firstAvatarFrame={ms:Math.round(performance.now()),requests:performance.getEntriesByType('resource').map(e=>({name:e.name,end:Math.round(e.responseEnd)}))};
          }));
        }
      }).observe(document,{subtree:true,attributes:true,childList:true});
    });
    const response=await page.goto(url,{waitUntil:'domcontentloaded'});
    expect(response?.ok()).toBe(true);
    await page.waitForFunction(()=>window.firstAvatarFrame,{},{timeout:20000});
    const result=await page.evaluate(()=>window.firstAvatarFrame);
    expect(errors).toEqual([]);
    results.push({ms:result.ms,models:[...models],resources:result.requests.filter(x=>x.name.includes('/models/')).map(x=>({file:x.name.split('/').at(-1),end:x.end}))});
    await context.close();
  }
}finally{await browser.close()}
console.log(JSON.stringify({url,profile:'Playwright WebKit / iPhone SE',results},null,2));
