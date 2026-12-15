import { chromium, devices, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';

const dist=resolve(process.env.DIST_DIR||'dist');
const output=resolve(process.env.REVIEW_WEB_OUT||'status/review/web');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css',
  '.glb':'model/gltf-binary','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json'};
const prefix='/ai-companion-game/';
const server=createServer(async (req,res)=>{
  try{
    const path=new URL(req.url,'http://127.0.0.1').pathname;
    if(!path.startsWith(prefix))return res.writeHead(404).end();
    const file=resolve(dist,decodeURIComponent(path.slice(prefix.length))||'index.html');
    if(!file.startsWith(dist+'/'))return res.writeHead(404).end();
    const body=await readFile(file);
    res.writeHead(200,{'Content-Type':types[extname(basename(file))]||'application/octet-stream',
      'Content-Length':body.length,'Cache-Control':'no-store'}).end(body);
  }catch{res.writeHead(404).end();}
});

let browser,page;
const errors=[];
try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']});
  const context=await browser.newContext({...devices['iPhone 13'],locale:'uk-UA',viewport:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:'block'});
  page=await context.newPage();
  page.on('pageerror',error=>errors.push(String(error)));
  let releaseOutfit;
  const outfitGate=new Promise(resolve=>{releaseOutfit=resolve;});
  let waiting=false;
  await page.route(/\/models\/outfit-[^/]+\.glb(?:\?|$)/,async route=>{
    if(!waiting){
      waiting=true;
      let timeout;
      await Promise.race([outfitGate,new Promise(resolve=>{timeout=setTimeout(resolve,15000);})]);
      clearTimeout(timeout);
    }
    await route.continue();
  });
  await page.goto(`http://127.0.0.1:${server.address().port}${prefix}`);
  await page.getByRole('button',{name:'Мені є 18',exact:true}).click();
  const progress=page.getByRole('progressbar',{name:'Завантаження 3D-сцени'});
  await expect(progress).toBeVisible({timeout:15000});
  await expect.poll(async()=>Number(await progress.getAttribute('value')),{timeout:10000}).toBeGreaterThan(0);
  const measured=Number(await progress.getAttribute('value'));
  if(measured>=100)throw Error('Expected the model still to be loading');
  await mkdir(output,{recursive:true});
  await page.screenshot({path:resolve(output,'01-loading.jpg'),type:'jpeg',quality:92,timeout:30000});
  releaseOutfit();
  await expect(page.locator('.companion-canvas[data-scene-ready="true"] canvas')).toBeVisible({timeout:30000});
  await expect(progress).not.toBeVisible();
  await page.getByRole('button',{name:'Обрати стиль',exact:true}).click();
  await page.getByRole('button',{name:'Увійти до кімнати',exact:true}).click();
  const skip=page.getByRole('button',{name:'Пропустити',exact:true});
  if(await skip.isVisible())await skip.click();
  const on=page.getByRole('button',{name:'Увімкнути звук',exact:true});
  const off=page.getByRole('button',{name:'Вимкнути звук',exact:true});
  await expect(on).toHaveAttribute('aria-pressed','false');
  await on.click();
  await expect(off).toHaveAttribute('aria-pressed','true');
  await off.click();
  await expect(on).toHaveAttribute('aria-pressed','false');
  if(errors.length)throw Error(errors.join('\n'));
  console.log(`390×844 loader captured at ${measured}%; audio button on/off verified.`);
}catch(error){
  if(process.env.REVIEW_DEBUG&&page){
    console.error(errors,await page.locator('body').innerText().catch(()=>''));
    await page.screenshot({path:process.env.REVIEW_DEBUG,type:'jpeg'}).catch(()=>{});
  }
  throw error;
}finally{
  await browser?.close();
  server.close();
}
