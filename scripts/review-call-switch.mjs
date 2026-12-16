/** Run against a served production Vite build. Render and capture real 3D. */
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium,webkit,devices,expect} from '@playwright/test';
import sharp from 'sharp';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4176/';
const output=resolve(process.env.REVIEW_OUTPUT||'status/review/switch');
await mkdir(output,{recursive:true});
const isWebKit=process.env.REVIEW_ENGINE==='webkit';
const browser=isWebKit?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,args:[
 '--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage',
]});
const evidence={browser:isWebKit?'WebKit':'Chromium',viewport:[390,844],devicePixelRatio:3};
try{
 const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:3,locale:'uk-UA',serviceWorkers:'block'});
 const errors=[];
 page.on('pageerror',err=>errors.push(String(err)));
 const call=page.locator('[data-call-screen="active"]');
 const surface=page.getByRole('button',{name:'Керування дзвінком',exact:true});
 const switchButton=page.locator('[data-switch-companion]');
 const ready=page.locator('[data-avatar-ready="true"]');
 const capture=async name=>{
   const png=await page.screenshot({scale:'css',type:'png'});
   const info=await sharp(png).metadata();
   assert.deepEqual([info.width,info.height],evidence.viewport);
   await sharp(png).jpeg({quality:93,mozjpeg:true,chromaSubsampling:'4:4:4'}).toFile(resolve(output,name+'.jpg'));
 };
 await page.goto(url);
 await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
 await page.getByRole('button',{name:'Міра',exact:true}).tap();
 await expect(call).toHaveAttribute('data-call-companion','female');
 await expect(ready).toBeVisible({timeout:45000});
 await expect(switchButton).toHaveCount(0);
 await surface.tap({position:{x:195,y:405}});
 await expect(switchButton).toHaveAccessibleName('Перемкнути співрозмовника: Марко');
 await page.getByRole('button',{name:'Одяг',exact:true}).tap();
 await expect(page.getByText('Поки є лише стандартний одяг.',{exact:true})).toBeVisible();
 await capture('01-menu');
 assert.equal(await ready.locator('canvas').count(),1);
 // Hold the real model response briefly so the genuine loading poster is reproducible.
 let resume;
 const hold=new Promise(resolve=>{resume=resolve;});
 await page.route(/\/avatars\/marko\.glb(?:\?.*)?$/,async route=>{await hold;await route.continue();},{times:1});
 try{
   await switchButton.tap();
   await expect(call).toHaveAttribute('data-call-companion','male');
   await expect(page.locator('[data-poster-visible="true"]')).toBeVisible();
   assert.match(await page.locator('[data-call-backdrop]').getAttribute('data-call-backdrop'),/^marko-/);
   await expect(ready).toHaveCount(0);
   await expect(switchButton).toHaveCount(0);
   await capture('02-transition');
 }finally{resume();}
 await expect(ready.locator('canvas')).toBeVisible({timeout:45000});
 await expect(page.locator('[data-poster-visible="false"]')).toHaveCSS('opacity','0',{timeout:10000});
 await ready.locator('.talking-head-room').evaluate(img=>img.decode());
 await capture('03-marko');
 await page.reload();
 await expect(call).toHaveAttribute('data-call-companion','male');
 await expect(ready.locator('canvas')).toBeVisible({timeout:45000});
 await surface.tap({position:{x:195,y:405}});
 await expect(switchButton).toHaveAccessibleName('Перемкнути співрозмовника: Міра');
 await switchButton.tap();
 await expect(call).toHaveAttribute('data-call-companion','female');
 await expect(ready.locator('canvas')).toBeVisible({timeout:45000});
 assert.deepEqual(errors,[]);
 Object.assign(evidence,{lastCompanionSurvivesReload:true,reverseSwitch:true,realPosterFade:true,wardrobeDefaultOnly:true,pageErrors:errors});
 await writeFile(resolve(output,'capture.json'),JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
}finally{await browser.close();}
