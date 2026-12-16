import {webkit,devices,expect} from '@playwright/test';
const browser=await webkit.launch();
const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/';
try{
 const page=await browser.newPage({...devices['iPhone SE'],locale:'uk-UA',serviceWorkers:'block'});
 const errors=[],requests=[];
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 page.on('pageerror',e=>errors.push(String(e)));
 page.on('request',req=>{
  const file=new URL(req.url()).pathname.split('/').at(-1);
  if(file?.endsWith('.glb'))requests.push(file);
 });
 const button=name=>page.getByRole('button',{name,exact:true});
 const ready=()=>page.locator('.companion-canvas[data-scene-ready=true] canvas').waitFor({timeout:20000});
 await page.goto(url);
 await button('Мені є 18').tap();
 await ready();
 expect([...new Set(requests)].sort()).toEqual(['outfit-woman-home.glb','woman.glb']);
 await button('Обрати стиль').tap();
 await button('Коротка').tap();
 await expect.poll(()=>requests.includes('woman-groom-crop.glb')).toBe(true);
 await ready();
 await button('Светр').tap();
 await expect.poll(()=>requests.includes('outfit-woman-sweater.glb')).toBe(true);
 await ready();
 expect(requests.filter(f=>f==='woman.glb')).toHaveLength(1);
 expect([...new Set(requests)].sort()).toEqual(['outfit-woman-home.glb','outfit-woman-sweater.glb','woman-groom-crop.glb','woman.glb']);
 expect(errors).toEqual([]);
 console.log('Only the chosen groom/outfit fetched; body reused.');
}finally{await browser.close()}
