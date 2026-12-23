import {webkit,devices,expect} from '@playwright/test';
import {MARKO_ENABLED} from '../shared/companions.mjs';
const browser=await webkit.launch();
const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/';
try{
 const fresh=await browser.newPage({...devices['iPhone SE'],locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
 await fresh.addInitScript(()=>{Date.prototype.getHours=()=>19});
 const early=[];
 // Hold only the first exact-wardrobe image; release it before reload.
 let releasePoster,continuePoster,posterStarted=false;
 const posterHeld=new Promise(resolve=>{releasePoster=resolve});
 const posterResumed=new Promise(resolve=>{continuePoster=resolve});
 await fresh.route(/\/posters\/.*\.webp/,async route=>{
  posterStarted=true;
  await posterHeld;
  try{await route.continue()}finally{continuePoster()}
 },{times:1});
 fresh.on('request',req=>early.push(new URL(req.url()).pathname));
 await fresh.goto(new URL("?video=0",url).href);
 const b=name=>fresh.getByRole('button',{name,exact:true});
 await expect(b('Мені є 18')).toBeEnabled();
 expect(early.some(x=>/\.(?:glb|js|css)$/.test(x))).toBe(false);
 await fresh.route('**/assets/TalkingHeadScene-*.js',async route=>{
  await new Promise(resolve=>setTimeout(resolve,1350));
  await route.continue();
 });
 await b('Мені є 18').tap();
 await expect(fresh.getByRole('heading',{name:'Обери співрозмовника'})).toBeVisible();
 await expect(b('Марко')).toHaveCount(MARKO_ENABLED?1:0);
 await b(MARKO_ENABLED?'Марко':'Міра').tap();
 await expect(fresh.locator('.call-portrait')).toBeVisible();
 await expect.poll(()=>posterStarted).toBe(true);
 const bytes=await fresh.locator('.call-portrait').evaluate(image=>{
  const shown=image.src.startsWith('data:')?image.src:getComputedStyle(image).backgroundImage;
  const raw=shown.match(/data:image\/webp;base64,([A-Za-z0-9+/=]+)/)?.[1];
  return raw?atob(raw).length:0;
 });
 expect(bytes).toBeGreaterThan(0);expect(bytes).toBeLessThanOrEqual(60000);
 releasePoster();await posterResumed;
 await expect(fresh.locator('[data-avatar-ready=true] canvas')).toBeVisible({timeout:20000});
 await fresh.unroute('**/assets/TalkingHeadScene-*.js');
 await fresh.reload();
 await expect(fresh.locator('main[data-call-screen=active] .video-call-surface')).toBeVisible();
 await expect(fresh.locator('main[data-call-screen=character]')).toHaveCount(0);
 await expect(fresh.locator('[data-scene-ready=true] canvas')).toBeVisible({timeout:20000});
 await expect.poll(()=>fresh.evaluate(()=>performance.getEntriesByName('tykho:avatar-first-frame')[0]?.startTime??0)).toBeGreaterThan(0);
 console.log('Consent kept independent of JS/models; inline WebP call portrait, real 3D frame and direct returning call verified.');
}finally{await browser.close()}
