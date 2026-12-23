import {chromium,devices,expect} from '@playwright/test';import {mkdir,writeFile} from 'node:fs/promises';import assert from 'node:assert/strict';
const b=await chromium.launch({executablePath:process.env.CHROMIUM_BIN,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const out=process.env.OUT||'status/review/phone-eye-level/rooms';await mkdir(out,{recursive:true});
try{
 const receipts=[];
 for(const room of ['default','kitchen'])for(const hour of [12,20]){
  const page=await b.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},screen:{width:390,height:844},deviceScaleFactor:1,locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
  await page.addInitScript(({room,hour})=>{Date.prototype.getHours=()=>hour;localStorage.setItem('tykho:call-room:female',room);localStorage.setItem('tykho:call-output',JSON.stringify({volume:0,muted:true,subtitles:false}));window.__portraitProfileSettings={ratio:1,fixed:true,split:false,handheld:false};},{room,hour});
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto(process.env.REVIEW_URL||'http://127.0.0.1:4276/',{waitUntil:'domcontentloaded'});await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();await page.getByRole('button',{name:'Міра',exact:true}).tap();
  const scene=page.locator('[data-avatar-variant=rb][data-avatar-ready=true]');await expect(scene).toBeVisible({timeout:60000});
  const img=scene.locator(':scope > .talking-head-room:not([data-room-staged])');
  await img.evaluate(i=>i.decode());await expect.poll(()=>scene.locator('.call-portrait-fade').evaluate(i=>Number(getComputedStyle(i).opacity)),{timeout:10000}).toBeLessThan(.01);
  const evidence=await img.evaluate(i=>({width:i.naturalWidth,height:i.naturalHeight,filter:getComputedStyle(i).filter,src:i.currentSrc}));
  assert(evidence.width>0);if(process.env.BASELINE!=='1')assert(parseFloat(evidence.filter.match(/blur\(([\d.]+)px\)/)?.[1])<=1.3);
  assert.deepEqual(errors,[]);
  const file=room+'-'+(hour===12?'day':'evening')+'.png';
  await page.addStyleTag({content:'.video-call-caption,.video-call-human-caption,#clean-call-controls,.call-caption-overlay{visibility:hidden!important}'});
  await page.screenshot({path:out+'/'+file,scale:'css'});
  receipts.push({file,room,hour,evidence});console.log(file,evidence);
  await page.close();
 }
 await writeFile(out+'/capture.json',JSON.stringify(receipts,null,2)+'\n');
}finally{await b.close()}
