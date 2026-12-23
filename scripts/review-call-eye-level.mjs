/** Real 3D call camera review using the Vite review-mode entry point. */
import assert from 'node:assert/strict';
import {chromium,devices,expect} from '@playwright/test';
import {writeFile,mkdir} from 'node:fs/promises';
const output=process.env.OUT||'status/review/phone-eye-level/runtime';
const baseline=process.env.BASELINE==='1';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']});
await mkdir(output,{recursive:true});
try{
 const cases=[['grip',.2],['grip',3.2],['grip',6.0],['distance',2.65],['distance',6.3],['table',2.3],['table',4.5],['table',9.55],['walk',2.55],['walk',5.0],['walk',9.5],['show',3.35],['show',5.4],['show',10.8]];
 const profiles=process.env.PROFILES?.split(',')||['iPhone 13','iPhone SE'];
 const result=[];
 for(const profile of profiles){
   const viewport=profile==='iPhone SE'?{width:375,height:667}:{width:390,height:844};
   const page=await browser.newPage({...devices[profile],viewport,screen:viewport,locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block',deviceScaleFactor:1});
   await page.addInitScript(()=>{Date.prototype.getHours=()=>12;localStorage.setItem('tykho:call-output',JSON.stringify({volume:0,muted:true,subtitles:false})); window.__portraitProfileSettings={ratio:1,fixed:true,split:false,handheldProbe:true};});
   const errors=[];
   page.on('pageerror',e=>errors.push(String(e)));
   await page.goto(process.env.REVIEW_URL||'http://127.0.0.1:4276/',{waitUntil:'domcontentloaded'});
   await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
   await page.getByRole('button',{name:'Міра',exact:true}).tap();
   const c=page.locator('[data-avatar-variant=rb][data-avatar-ready=true] canvas');
   await expect(c).toBeVisible({timeout:60000});
   await expect.poll(()=>c.evaluate(x=>x.__callHandheld?.roomReady),{timeout:60000}).toBe(true);
   await page.addStyleTag({content:'.video-call-caption,.video-call-human-caption,#clean-call-controls,.call-caption-overlay{visibility:hidden!important}'});
   const receipts=[];
   const verify=pose=>{
     if(baseline)return;
     assert(pose.lensAboveEye>=.002&&pose.lensAboveEye<=.10,'eye-level lens');
     assert(Math.abs(pose.eyeNdc[0])<.035&&pose.eyeNdc[1]>0&&pose.eyeNdc[1]<.19,'centered face');
   };
   const capture=async (name,scenario,at)=>{
     const pose=await c.evaluate(x=>({...x.__callHandheld}));
     verify(pose);
     const file=profile.replaceAll(' ','-').toLowerCase()+'-'+name+'.png';
     await page.screenshot({path:output+'/'+file,scale:'css'});
     receipts.push({file,scenario,at,pose});
     console.log(profile,name,pose.lensAboveEye,pose.eyeNdc,pose.view);
   };
   const setCase=async (scenario,at)=>{
     await page.evaluate(({scenario,at})=>{window.__portraitProfileSettings.handheldScenario=scenario;window.__portraitProfileSettings.handheldAt=at;},{scenario,at});
     await expect.poll(()=>c.evaluate(x=>[x.__callHandheld?.scenario,x.__callHandheld?.elapsed]),{timeout:20000}).toEqual([scenario,at]);
   };
   for(const [scenario,at] of (process.env.ONLY_ORBIT==='1'?[]:cases)){
     await setCase(scenario,at);
     await capture(scenario+'-'+at,scenario,at);
   }
   if(!baseline){
     await setCase('grip',.2);
     const cdp=await page.context().newCDPSession(page);
     const touch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y],id)=>({x,y,id}))});
     const swipe=async (x,y,dx,dy)=>{
       await touch('touchStart',[[x,y]]);
       for(let n=1;n<=10;n++){await touch('touchMove',[[x+dx*n/10,y+dy*n/10]]);await new Promise(r=>setTimeout(r,25));}
       await touch('touchEnd',[]);
     };
     const view=()=>c.evaluate(x=>x.__callHandheld?.view);
     const doubleTap=async()=>{for(let n=0;n<2;n++){await touch('touchStart',[[155,190]]);await touch('touchEnd',[]);}};
     await swipe(45,180,260,150);
     await expect.poll(async()=>{let v=await view();return v?.yaw< -55&&v?.pitch>17;},{timeout:12000}).toBe(true);
     await capture('swipe-left-high','orbit',null);
     await swipe(320,400,-275,-160);
     await swipe(320,400,-275,-160);
     await expect.poll(async()=>{let v=await view();return v?.yaw>55&&v?.pitch< -17;},{timeout:12000}).toBe(true);
     await capture('swipe-right-low','orbit',null);
     await doubleTap();
     await expect.poll(async()=>{let v=await view();return !!v&&Math.abs(v.yaw)<2&&Math.abs(v.pitch)<2;},{timeout:12000}).toBe(true);
     await capture('reset','orbit',null);
     await touch('touchStart',[[145,300],[215,300]]);
     for(let i=1;i<=8;i++){await touch('touchMove',[[145-i*5,300],[215+i*5,300]]);await new Promise(r=>setTimeout(r,20));}
     await touch('touchEnd',[]);
     await expect.poll(async()=>{let v=await view();return v?.zoom<.81;},{timeout:12000}).toBe(true);
     await capture('pinch-close','orbit',null);
     await doubleTap();
     await expect.poll(async()=>{let v=await view();return !!v&&Math.abs(v.zoom-1)<.02;},{timeout:12000}).toBe(true);
     await touch('touchStart',[[100,300],[260,300]]);
     for(let i=1;i<=8;i++){await touch('touchMove',[[100+i*5,300],[260-i*5,300]]);await new Promise(r=>setTimeout(r,20));}
     await touch('touchEnd',[]);
     await expect.poll(async()=>{let v=await view();return v?.zoom>1.17;},{timeout:12000}).toBe(true);
     await capture('pinch-far','orbit',null);
     await doubleTap();
     await expect.poll(async()=>{let v=await view();return !!v&&Math.abs(v.zoom-1)<.02;},{timeout:12000}).toBe(true);
     await cdp.detach();
   }
   assert.deepEqual(errors,[]);
   result.push({profile,viewport,receipts});
   await page.close();
 }
 await writeFile(output+'/capture.json',JSON.stringify(result,null,2)+'\n');
}finally{await browser.close()}
