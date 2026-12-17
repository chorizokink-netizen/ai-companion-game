import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium,devices,expect} from '@playwright/test';
import sharp from 'sharp';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4272/';
const output=process.env.REVIEW_OUTPUT||'status/review/alive-details';
const viewport={width:390,height:844},dpr=3;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',
 args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']});
const inhaleOnly=process.env.REVIEW_INHALE_ONLY==='1';
const fpsOnly=process.env.REVIEW_FPS_ONLY==='1';
const report={client:'iPhone 13 viewport emulation (Chromium)',viewport,dpr,casts:{}};
const prompt='У мене вийшло!';
const line='Ура! Я справді радію разом із тобою. Це чудова новина!';
await mkdir(output,{recursive:true});
try{
 for(const [cast,button,hour] of [['mira','Міра',12],['marko','Марко',20]]){
   if(process.env.REVIEW_CAST&&process.env.REVIEW_CAST!==cast)continue;
   const record=report.casts[cast]={};
   for(const on of inhaleOnly?[true]:[false,true]){
    const page=await browser.newPage({...devices['iPhone 13'],viewport,screen:viewport,deviceScaleFactor:dpr,locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
    const faults=[];page.on('pageerror',err=>{faults.push(String(err));console.error(err)});
    page.on('console',msg=>{if(/shader error|avatar failed/i.test(msg.text())){faults.push(msg.text());console.error(msg.text())}});
    await page.addInitScript(({hour,on})=>{
      Date.prototype.getHours=()=>hour;
      localStorage.setItem('tykho:call-output',JSON.stringify({volume:100,muted:false,subtitles:false}));
      window.__portraitProfileSettings={ratio:1,fixed:true,split:false,idleProbe:true,aliveProbe:true,aliveDetails:on};
      const review=window.__aliveReview={frames:[],head:null,last:0,freeze:null};
      window.__callEmotionReviewFrame=(head,canvas,node,now)=>{
       const pose=canvas.__callAlive;
       review.head=head;
       if(pose){
        review.frames.push({...pose,n:canvas.__callRenderedFrames});
        if(review.frames.length>650)review.frames.shift();
       }
       if(review.freeze&&review.freeze(pose)){
        review.frozen=pose;review.freeze=null;window.__portraitProfileSettings.holdFirstFrame=true;
       }
      };
    },{hour,on});
    await page.route(/\/src\/ai\/local-dialog\.js(?:\?.*)?$/,async route=>{
     const response=await route.fetch(),source=await response.text(),marker='reply(input){';
     assert(source.includes(marker));
     await route.fulfill({response,body:source.replace(marker,marker+'if(input==='+JSON.stringify(prompt)+')return '+JSON.stringify({text:line,reaction:{mood:'happy'}})+';')});
    });
    const b=name=>page.getByRole('button',{name,exact:true});
    await page.goto(url);
    await b('Мені є 18').tap();await b(button).tap();
    const canvas=page.locator('[data-avatar-variant="rb"][data-avatar-ready="true"] canvas');
    await expect(canvas).toBeVisible({timeout:60000});
    await expect.poll(()=>canvas.evaluate(x=>x.__callHeadFramed),{timeout:30000}).toBe(true);
    await page.waitForTimeout(1000);
    const fps=await canvas.evaluate(async el=>{
     const runs=[];
     for(let i=0;i<5;i++){
      const n=el.__callRenderedFrames, t=performance.now();await new Promise(r=>setTimeout(r,1100));
      runs.push(Math.round(10000*(el.__callRenderedFrames-n)/(performance.now()-t))/10);
     }
     return {runs,median:[...runs].sort((a,b)=>a-b)[2]};
    });
    record[on?'after':'before']={fps};console.log(cast,on?'after':'before',fps);
    if(fpsOnly)await writeFile(output+'/fps-audit.json',JSON.stringify(report,null,2)+'\n');
    if(fpsOnly||!on){await page.close();continue}
    const surface=b('Керування дзвінком'),menu=page.locator('#clean-call-controls');
    const cdp=await page.context().newCDPSession(page);
    const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
    const swipe=async(dx,dy)=>{
     await touch('touchStart',210,360);
     for(let n=1;n<=10;n++){
      await touch('touchMove',210+dx*n/10,360+dy*n/10);
      await page.waitForTimeout(18);
     }
     await touch('touchEnd',0,0);
    };
    const prepare=async()=>{
     await page.evaluate(()=>window.__aliveReview.head.renderer.setPixelRatio(3));
     await page.waitForFunction(()=>document.querySelector('[data-avatar-variant="rb"] canvas')?.width===1170);
    };
    const grab=async name=>{
     const image=await sharp(await page.screenshot({scale:'device',style:`
       .video-call-caption,.video-call-human-caption,#clean-call-controls,.call-caption-overlay{visibility:hidden!important}
     `})).webp({quality:79}).toBuffer({resolveWithObject:true});
     assert.deepEqual([image.info.width,image.info.height],[1170,2532]);
     const file=cast+'-'+name+'.webp';await writeFile(output+'/'+file,image.data);
     const state=await canvas.evaluate(el=>({pose:el.__callAlive,n:el.__callRenderedFrames,canvas:[el.width,el.height]}));
     assert.deepEqual(state.canvas,[1170,2532]);
     return {file,...state};
    };
    const marks=()=>page.evaluate(()=>performance.getEntriesByName('tykho:local-voice-start').map(e=>({...e.detail,at:e.startTime})));
    await surface.tap();await expect.poll(async()=> (await marks())[0]?.source,{timeout:40000}).toBe('bundled');
    await page.waitForTimeout(4600);
    if(!inhaleOnly){
    // Timing is measured at the matched FPS profile, not while forcing a
    // software renderer to read back 3×-retina screenshots.
    const started=await page.evaluate(()=>performance.now());
    await swipe(-120,0);
    await page.waitForTimeout(500);
    const trace=await page.evaluate(()=>window.__aliveReview.frames);
    const eyes=trace.find(f=>f.at>=started&&f.gaze&&f.eyeYaw>.035);
    const head=trace.find(f=>eyes&&f.at>=eyes.at&&f.headYaw>.006);
    assert(eyes&&head,'no eye/head response to real touch swipe');
    record.followMs=Math.round(head.at-eyes.at);
    assert(record.followMs>=150&&record.followMs<=300,`Eye/head order: ${record.followMs} ms`);
    for(let i=0;i<2;i++){await touch('touchStart',210,360);await touch('touchEnd',0,0);await page.waitForTimeout(65);}
    await page.waitForFunction(()=>!document.querySelector('[data-avatar-variant="rb"] canvas')?.__callAlive?.gaze,undefined,{timeout:7500});
    await prepare();
    record.swipe=[await grab('swipe-01')];
    await swipe(-120,0);
    record.swipe.push(await grab('swipe-02'));await page.waitForTimeout(360);
    record.swipe.push(await grab('swipe-03'));
    assert(record.swipe[2].pose.headYaw>.10);
    record.turn=[await grab('turn-01')];
    await swipe(22,87);
    record.turn.push(await grab('turn-02'));await page.waitForTimeout(310);
    record.turn.push(await grab('turn-03'));
    assert(record.turn[2].pose.headPitch>.04);
    await writeFile(output+'/capture-audit.json',JSON.stringify(report,null,2)+'\n');
    }else await prepare();
    // Compare the pre-reply look, the real peak before the sampled WAV, and
    // the release while speaking. Freeze only the render loop, never audio.
    if(!await menu.isVisible())await surface.tap();
    await b('Написати повідомлення').tap();
    await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill(prompt);
    await prepare();record.inhale=[await grab('inhale-01')];
    await page.evaluate(()=>window.__aliveReview.freeze=p=>p?.lead>0&&p.breath>.67&&p.chestDepth>1.015);
    await b('Надіслати повідомлення').tap();
    try{await page.waitForFunction(()=>Boolean(window.__aliveReview.frozen),undefined,{timeout:35000});}
    catch(error){
     console.error('Inhale trace',await page.evaluate(()=>{
       const frames=window.__aliveReview.frames;
       return {max:Math.max(...frames.map(x=>x.chestDepth??0)),lead:frames.filter(x=>x.lead>0).slice(-12),
        marks:performance.getEntriesByType('mark').filter(x=>/voice|turn/.test(x.name)).slice(-22).map(x=>[x.name,x.detail])};
     }));
     throw error;
    }
    record.inhale.push(await grab('inhale-02'));
    await page.evaluate(()=>window.__portraitProfileSettings.holdFirstFrame=false);
    await expect.poll(async()=> (await marks()).at(-1)?.source,{timeout:60000}).toBe('piper');
    await page.waitForTimeout(920);record.inhale.push(await grab('inhale-03'));
    record.audio=(await marks()).at(-1);
    assert(record.inhale[1].pose.at<record.audio.audioAt,'captured inhale must precede Piper audio');
    assert(record.inhale[1].pose.breath>record.inhale[2].pose.breath);
    assert.deepEqual(faults,[]);
    await writeFile(output+'/capture-audit.json',JSON.stringify(report,null,2)+'\n');
    await page.close();
   }
 }
}finally{await browser.close()}
