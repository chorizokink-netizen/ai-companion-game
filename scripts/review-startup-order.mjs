import {webkit,devices,expect} from '@playwright/test';
const browser=await webkit.launch();
const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/';
try{
 const fresh=await browser.newPage({...devices['iPhone SE'],locale:'uk-UA',serviceWorkers:'block'});
 const early=[];
 fresh.on('request',req=>early.push(new URL(req.url()).pathname));
 await fresh.goto(url);
 const b=name=>fresh.getByRole('button',{name,exact:true});
 await expect(b('Мені є 18')).toBeEnabled();
 expect(early.some(x=>/\.(?:glb|js|css)$/.test(x))).toBe(false);
 await fresh.route('**/assets/TalkingHeadScene-*.js',async route=>{
  await new Promise(resolve=>setTimeout(resolve,1350));
  await route.continue();
 });
 await b('Мені є 18').tap();
 await expect(fresh.getByRole('heading',{name:'Обери співрозмовника'})).toBeVisible();
 await b('Марко').tap();
 await expect(fresh.locator('.call-portrait')).toBeVisible();
 const bytes=await fresh.locator('.call-portrait').evaluate(image=>{
  const raw=image.src.split(',')[1]||'';
  return image.src.startsWith('data:image/webp;base64,')?atob(raw).length:0;
 });
 expect(bytes).toBeGreaterThan(0);expect(bytes).toBeLessThanOrEqual(60000);
 await expect(fresh.locator('[data-avatar-ready=true] canvas')).toBeVisible({timeout:20000});
 await fresh.unroute('**/assets/TalkingHeadScene-*.js');
 await fresh.reload();
 await expect(fresh.locator('main[data-call-screen=active] .video-call-surface')).toBeVisible();
 await expect(fresh.locator('main[data-call-screen=character]')).toHaveCount(0);
 await expect(fresh.locator('[data-scene-ready=true] canvas')).toBeVisible({timeout:20000});
 const first=await fresh.evaluate(()=>performance.getEntriesByName('tykho:avatar-first-frame')[0]?.startTime);
 expect(first).toBeGreaterThan(0);
 console.log('Consent kept independent of JS/models; inline WebP call portrait, real 3D frame and direct returning call verified.');
}finally{await browser.close()}
