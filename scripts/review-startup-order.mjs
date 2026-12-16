import {webkit,devices,expect} from '@playwright/test';
const browser=await webkit.launch();
const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/';
try{
 const fresh=await browser.newPage({...devices['iPhone SE'],locale:'uk-UA'});
 const early=[];
 fresh.on('request',req=>early.push(new URL(req.url()).pathname));
 await fresh.goto(url);
 const gate=fresh.getByRole('button',{name:'Мені є 18',exact:true});
 await expect(gate).toBeEnabled();
 expect(early.some(x=>/\.(?:glb|js|css)$/.test(x))).toBe(false);
 await fresh.route('**/assets/Room-*.js',async route=>{
  await new Promise(resolve=>setTimeout(resolve,1300));
  await route.continue();
 });
 await gate.tap();
 const portrait=fresh.locator('#entry-splash img, .scene-startup-portrait').first();
 await expect(portrait).toBeVisible();
 const bytes=await portrait.evaluate(image=>{
  const raw=image.src.split(',')[1]||'';
  return image.src.startsWith('data:image/webp;base64,')?atob(raw).length:0;
 });
 expect(bytes).toBeGreaterThan(0);
 expect(bytes).toBeLessThanOrEqual(60000);
 await expect(fresh.locator('[data-avatar-ready=true] canvas')).toBeVisible({timeout:20000});
 await fresh.close();
 const saved=await browser.newPage({...devices['iPhone SE'],locale:'uk-UA'});
 const errors=[];
 saved.on('pageerror',err=>errors.push(err.message));
 saved.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
 await saved.addInitScript(()=>{
  localStorage.setItem('tykho:age','true');
  localStorage.setItem('tykho:avatar',JSON.stringify({name:'Олег',gender:'male',hair:'sweep',outfit:'hoodie'}));
  localStorage.setItem('tykho:tutorialDone','true');
 });
 await saved.goto(url);
 await expect(saved.locator('[data-scene-ready=true] canvas')).toBeVisible({timeout:25000});
 const order=await saved.evaluate(()=>{
  const first=performance.getEntriesByName('tykho:avatar-first-frame')[0]?.startTime;
  const manifests=performance.getEntriesByType('resource').filter(e=>new URL(e.name).pathname.endsWith('/models/manifest.json')).map(e=>new URL(e.name).search);
  const files=performance.getEntriesByType('resource').filter(e=>e.name.includes('.glb')).map(e=>[new URL(e.name).pathname.split('/').at(-1),e.startTime]);
  return {first,files,manifests};
 });
 expect(order.first).toBeGreaterThan(0);
 expect(order.manifests).toContain('?v=9');
 expect([...new Set(order.manifests)]).toEqual(['?v=9']);
 expect(order.files.some(([file])=>file==='man-groom-sweep.glb')).toBe(true);
 expect(order.files.some(([file])=>file==='outfit-man-hoodie.glb')).toBe(true);
 expect(order.files.some(([file,time])=>file==='room.glb'&&time>=order.first)).toBe(true);
 expect(order.files.some(([file,time])=>/^(room|interaction-props)\.glb$/.test(file)&&time<order.first)).toBe(false);
 expect(order.files.some(([file])=>file==='outfit-man-sport.glb')).toBe(false);
 expect(errors).toEqual([]);
 console.log('18+ is independent of the app; inline selected WebP and avatar-first request order verified.');
}finally{await browser.close()}
