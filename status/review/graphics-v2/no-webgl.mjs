import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium,devices,webkit,expect} from '@playwright/test';

const origin=process.env.NO_WEBGL_URL||'http://127.0.0.1:4173/ai-companion-game/';
const useChromium=process.env.NO_WEBGL_ENGINE==='chromium';
const bin=process.env.NO_WEBGL_BIN;
const out=process.env.NO_WEBGL_OUT;
const launch=bin?{executablePath:bin}:{};
const browser=useChromium?await chromium.launch({...launch,args:['--no-sandbox','--disable-webgl']}):await webkit.launch(launch);
const rows=[];
const defaults={enabled:false,faces:{female:'mira-3',male:''}};
try{
 for(const [name,profile,prefs,query,failedTier,wantFace] of [
   ['automatic-default','iPhone 13',null,'','', 'mira-1'],
   ['saved-face-preference','iPhone SE',defaults,'','','mira-3'],
   ['high-tier-unavailable','iPhone 13',null,'','manifest720','mira-1'],
   ['high-opening-unavailable','iPhone 13',null,'','opening720','mira-1'],
   ['all-graded-packages-unavailable','iPhone SE',null,'','all',''],
   ['explicit-video-off','iPhone 13',null,'?video=0','',''],
   ...(useChromium?[['desktop-high-tier-unavailable','Desktop Chrome',null,'','manifest720','mira-1']]:[]),
 ]){
   if(process.env.NO_WEBGL_CASE&&process.env.NO_WEBGL_CASE!==name)continue;
   const press=locator=>profile==='Desktop Chrome'?locator.click():locator.tap();
   const ctx=await browser.newContext({...devices[profile],locale:'uk-UA',serviceWorkers:'block'});
   await ctx.addInitScript(prefs=>{
     Date.prototype.getHours=()=>12;
     if(prefs&&window.parent===window)localStorage.setItem('tykho:call-video-v1',JSON.stringify(prefs));
     window.__noWebGLAttempts=0;
     const get=HTMLCanvasElement.prototype.getContext;
     HTMLCanvasElement.prototype.getContext=function(type,...args){
       if(/webgl/i.test(type)){window.__noWebGLAttempts++;return null;}
       return get.call(this,type,...args);
     };
   },prefs);
   const page=await ctx.newPage(),errors=[],warnings=[],media=[],avatarRequests=[],legacyRequests=[];
   if(failedTier)await page.route(/\/media-mobile-\d+-[a-f0-9]+\//,r=>{
     const url=r.request().url();
     const failed=failedTier==='all'?url.endsWith('manifest.json'):
       url.includes('media-mobile-720-')&&(failedTier==='manifest720'?url.endsWith('manifest.json'):/\/state-(?:listen|greet)\.mp4$/.test(url));
     return failed?r.fulfill({status:503,body:'QA: unavailable media'}):r.continue();
   });
   page.on('console',message=>{if(message.type()==='warning')warnings.push(message.text())});
   page.on('pageerror',error=>errors.push(String(error)));
   page.on('request',request=>{
     if(/\/avatars\/.*\.glb(?:$|\?)/.test(request.url()))avatarRequests.push(request.url());
     if(/\/media-r5\/neural-packs\//.test(request.url()))legacyRequests.push(request.url());
   });
   page.on('response',resp=>{
    const url=new URL(resp.url());
    if(/\/media-mobile-\d+-[a-f0-9]+\//.test(url.pathname))media.push([resp.status(),url.pathname]);
   });
   await page.goto(new URL(query||'.',origin).href);
   await press(page.getByRole('button',{name:'Мені є 18',exact:true}));
   await press(page.locator('[data-persona=female]'));
   let resolution=null,advanced=false;
   if(wantFace){
     const root=page.locator('iframe[data-call-video-frame]');
     await expect(root).toHaveAttribute('src',new RegExp('face='+wantFace+'&fallback=3d$'));
     const child=page.frameLocator('iframe[data-call-video-frame]');
     await press(child.getByRole('button',{name:'Відповісти'}));
     const call=child.locator('#call');
     await expect(call).toHaveAttribute('data-screen','active');
     const expectedResolution=!failedTier&&profile==='iPhone 13'?'720x1280':'540x960';
     // Compact WebKit reuses its video element and can briefly clear its
     // dimensions while changing from listening to the recorded greeting.
     await expect.poll(async()=>{
       const evidence=await call.evaluate(async node=>{
         const activeFilm=()=>node.querySelector('video.film[data-front=true][data-ready=true]');
         const first=activeFilm();
         if(node.dataset.clip!=='listen'||!first?.videoWidth||first.paused)return null;
         const before={time:first.currentTime,src:first.currentSrc};
         await new Promise(resolve=>setTimeout(resolve,300));
         const second=activeFilm();
         if(node.dataset.clip!=='listen'||first!==second||before.src!==second?.currentSrc||!second.videoWidth||second.paused)return null;
         return {resolution:second.videoWidth+'x'+second.videoHeight,advanced:second.currentTime!==before.time};
       });
       if(evidence)({resolution,advanced}=evidence);
       return evidence;
     },{timeout:30_000}).toEqual({resolution:expectedResolution,advanced:true});
     assert(media.some(([status,path])=>status===200&&path.includes(wantFace)&&path.endsWith('manifest.json')));
     await expect(child.getByRole('button',{name:'Керування дзвінком'})).toBeVisible();
     assert.equal(await child.locator('#game-rockets').getAttribute('hidden'),'');
     await expect(child.getByText('Модель Rocketbox поки недоступна',{exact:true})).toHaveCount(0);
   }else{
     await expect(page.locator('main[data-call-screen=active] .scene-startup-portrait')).toBeVisible({timeout:25_000});
     await expect(page.locator('iframe[data-call-video-frame]')).toHaveCount(0);
     await expect(page.getByRole('button',{name:'Керування дзвінком'})).toBeVisible();
   }
   await expect(page.getByText('Модель Rocketbox поки недоступна',{exact:true})).toHaveCount(0);
   assert(warnings.some(text=>text.includes('WebGL 2 unavailable')));
   assert.deepEqual(errors,[]);
   assert.deepEqual(avatarRequests,[]);
   assert.deepEqual(legacyRequests,[]);
   const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('tykho:call-video-v1')));
   assert.deepEqual(saved,prefs);
   const probes=await page.evaluate(()=>window.__noWebGLAttempts);
   assert.equal(probes,1);
   const row={name,profile,face:wantFace||null,resolution,advanced,probeCount:probes,avatarRequests:avatarRequests.length,legacyRequests:legacyRequests.length,consoleOnly:true,preferencesUnchanged:true};
   if(out){await mkdir(out,{recursive:true});await page.screenshot({path:out+'/'+name+'.png',scale:'css'});}
   rows.push(row);
   console.log(JSON.stringify(row));
   await ctx.close();
 }
 if(out)await writeFile(out+'/no-webgl.json',JSON.stringify({engine:useChromium?'Chromium':'WebKit/WPE',version:browser.version(),physicalDevice:false,rows},null,2)+'\n');
}finally{await browser.close();}
