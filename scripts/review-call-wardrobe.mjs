/** Verify and capture the production call, with real models and no injected pose. */
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium,webkit,devices,expect} from '@playwright/test';
import sharp from 'sharp';
import {callTops} from '../src/call-top-options.js';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4212/';
const output=resolve(process.env.REVIEW_OUTPUT||'status/review/wardrobe');
const screenshots=process.env.REVIEW_IMAGES!=='0';
if(screenshots)await mkdir(output,{recursive:true});
const isWebKit=process.env.REVIEW_ENGINE==='webkit';
const browser=isWebKit?await webkit.launch():await chromium.launch({args:[
 '--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage',
]});
const evidence={browser:isWebKit?'WebKit':'Chromium',viewport:[390,844],devicePixelRatio:3,cast:{}};
try{
 const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:3,locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
 const errors=[],requested=[];
 page.on('pageerror',err=>errors.push(String(err)));
 page.on('request',req=>{
  const path=new URL(req.url()).pathname;
  if(path.endsWith('.glb'))requested.push(path);
 });
 const call=page.locator('[data-call-screen="active"]');
 const surface=page.getByRole('button',{name:'Керування дзвінком',exact:true});
 const menu=page.locator('#clean-call-controls');
 const tab=page.getByRole('button',{name:'Одяг',exact:true});
 const hair=page.getByRole('button',{name:'Зачіска',exact:true});
 const scene=page.locator('[data-avatar-ready="true"]');
 const canvas=scene.locator('canvas');
 const choice=key=>page.locator(`[data-call-top-option="${key}"]`);
 const open=()=>surface.tap({position:{x:195,y:395}});
 const close=()=>surface.tap({position:{x:195,y:395}});
 const capture=async name=>{
   if(!screenshots)return;
   const png=await page.screenshot({scale:'css',type:'png',animations:'disabled',timeout:15000});
   const info=await sharp(png).metadata();
   assert.deepEqual([info.width,info.height],evidence.viewport);
   await sharp(png).jpeg({quality:93,mozjpeg:true,chromaSubsampling:'4:4:4'}).toFile(resolve(output,name+'.jpg'));
 };
 async function stage(sex){
   await expect(call).toHaveAttribute('data-call-companion',sex);
   await expect(canvas).toBeVisible({timeout:45000});
   await expect(scene.locator('[data-poster-visible="false"]')).toHaveCSS('opacity','0',{timeout:10000});
   await scene.locator('img.talking-head-room').evaluate(img=>img.decode());
 }
 async function pick(key){
   if(!await choice(key).isVisible()){
    if(!await tab.isVisible())await open();
    await tab.tap();
   }
   await choice(key).tap();
   await expect(choice(key)).toHaveAttribute('aria-pressed','true');
   await expect(scene).toHaveAttribute('data-call-top',key,{timeout:16000});
 }
 async function switchCompanion(){
   if(!await menu.isVisible())await open();
   await page.locator('[data-switch-companion]').tap();
   await expect(menu).toHaveCount(0);
 }
 await page.goto(url);
 await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
 await page.getByRole('button',{name:'Міра',exact:true}).tap();
 for(const [gender,cast] of [['female','mira'],['male','marko']]){
   const base=() => requested.filter(path=>path.endsWith('/'+cast+'.glb')).length;
   await stage(gender);
   await expect(scene).toHaveAttribute('data-call-top','tee');
   await expect(menu).toHaveCount(0);
   const origin=await canvas.elementHandle();
   const baseRequests=base(),initial=requested.filter(path=>path.includes('/'+cast+'-top-')).length;
   assert.equal(initial,0,'starting garment must not fetch extra top GLBs');
   await open();
   await expect(menu).toBeVisible();
   await tab.tap();
   await expect(page.locator('[data-call-top-option]')).toHaveCount(3);
   const bounds=await menu.boundingBox();
   assert.ok(bounds.y>=570 && bounds.y+bounds.height<=844,'panel must not cover the face');
   for(const node of await page.locator('[data-call-top-option] img').all())
     assert.ok(await node.evaluate(img=>img.decode().then(()=>img.naturalWidth>0)));
   if(cast==='mira')await capture('01-menu');
   await hair.tap();
   await expect(page.getByText('Поточна зачіска',{exact:true})).toBeVisible();
   await expect(page.getByText('Нові зачіски ще готуються.',{exact:true})).toBeVisible();
   if(cast==='mira')await capture('02-hairstyle');
   const shownAt=Date.now();
   await expect(menu).toHaveCount(0,{timeout:8500});
   const hideObserved=Date.now()-shownAt;
   assert.ok(hideObserved>=1200,'wardrobe closed before user could inspect options');
   const options=Object.keys(callTops[gender]),[tee,one,two]=options;
   await capture(cast+'-'+tee);
   for(const key of [one,two]){
     await pick(key);
     if(await menu.isVisible())await close();
     await expect(menu).toHaveCount(0);
     await page.waitForTimeout(140);
     await capture(cast+'-'+key);
   }
   await pick(tee);
   await pick(two);
   assert.equal(await canvas.evaluate((current,initial)=>current===initial,origin),true,'outfit swapped without replacing canvas');
   assert.equal(base(),baseRequests,'outfit swaps must not re-download the base avatar');
   assert.equal(requested.filter(path=>path.includes('/'+cast+'-top-')).length,2,'each added garment must only fetch once per call');
   assert.equal(await page.evaluate(sex=>localStorage.getItem('tykho:call-top:'+sex),gender),two);
   await origin.dispose();
   evidence.cast[cast]={options,previewCount:3,menuTop:bounds.y,hideObservedMs:hideObserved,sameCanvas:true,sameBaseFetchCount:true,independentlySaved:two};
   console.log(cast,evidence.cast[cast]);
   if(cast==='mira')await switchCompanion();
 }
 await page.reload();
 await stage('male');
 await expect(scene).toHaveAttribute('data-call-top','turtleneck',{timeout:16000});
 await switchCompanion();
 await stage('female');
 await expect(scene).toHaveAttribute('data-call-top','plaid',{timeout:16000});
 assert.deepEqual(errors,[]);
 Object.assign(evidence,{hairReadinessPlaceholder:true,threeSecondAutoHide:true,restoredMarkoAfterReload:true,restoredMiraAfterSwitch:true,pageErrors:errors});
 if(screenshots)await writeFile(resolve(output,'capture.json'),JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
}finally{await browser.close();}
