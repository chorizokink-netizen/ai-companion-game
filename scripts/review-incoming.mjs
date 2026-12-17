import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {devices,expect,webkit} from '@playwright/test';
import sharp from 'sharp';

const source=process.env.INCOMING_URL??'https://chorizokink-netizen.github.io/ai-companion-game/';
const out=process.env.INCOMING_SHOTS??'status/review/incoming';
const browser=await webkit.launch(process.env.QA_PROXY?{proxy:{server:process.env.QA_PROXY}}:{});
const looks={female:{top:'plaid',hair:'shoulder-waves',room:'kitchen',id:'mira-kitchen-day'},male:{top:'turtleneck',hair:'brushed-back',room:'loggia',id:'marko-loggia-day'}};
async function open({standalone=true,cast='female',fresh=false,unavailableAudio=false,look=false,trackMedia=false,holdRing=false}={}){
 const ctx=await browser.newContext({...devices['iPhone 13'],viewport:{width:390,height:844},screen:{width:390,height:844},locale:'uk-UA',timezoneId:'UTC'});
 const page=await ctx.newPage();const errors=[];
 page.on("console",m=>{if(m.type()==="error")console.error(m.text())});
 page.on('pageerror',err=>errors.push(String(err)));
 await page.clock.setFixedTime(new Date('2026-12-17T12:00:00Z'));
 await page.addInitScript(({standalone,cast,fresh,unavailableAudio,look,trackMedia,holdRing})=>{
   Object.defineProperty(navigator,'standalone',{configurable:true,value:standalone});
   if(!fresh&&!localStorage.getItem('tykho:age')){
     localStorage.setItem('tykho:age','true');
     localStorage.setItem('tykho:avatar',JSON.stringify({gender:cast}));
     if(look){
       localStorage.setItem('tykho:call-top:'+cast,look.top);
       localStorage.setItem('tykho:call-hair:'+cast,look.hair);
       localStorage.setItem('tykho:call-room:'+cast,look.room);
     }
   }
   if(holdRing){
     // The real 1500 ms path is covered independently. The Linux browser's
     // software renderer can delay input injection, so hold the timer until
     // we can verify that the real touch cancels it rather than auto-answers.
     const schedule=window.setTimeout.bind(window),clear=window.clearTimeout.bind(window);
     const state=window.manualRing={scheduled:false,cancelled:false,fired:false,pending:null};
     window.setTimeout=(fn,delay,...args)=>{
       if(delay!==1500||typeof fn!=='function')return schedule(fn,delay,...args);
       state.scheduled=true;
       return state.pending=schedule((...values)=>{state.fired=true;fn(...values)},10000,...args);
     };
     window.clearTimeout=id=>{
       if(state.pending!==null&&id===state.pending)state.cancelled=true;
       return clear(id);
     };
   }
   if(trackMedia){
     window.playedDecline=[];
     HTMLMediaElement.prototype.play=function(){window.playedDecline.push(this.src);return Promise.resolve()};
   }
   if(unavailableAudio){
     window.reviewNotes=[];
     const nativeTimer=window.setTimeout.bind(window);
     window.reviewRingTimers=[];
     window.setTimeout=(fn,delay,...args)=>{
       if(delay!==1500||typeof fn!=='function')return nativeTimer(fn,delay,...args);
       const timer={delay,scheduled:performance.now()};
       window.reviewRingTimers.push(timer);
       return nativeTimer((...values)=>{timer.fired=performance.now();fn(...values)},delay,...args);
     };
     class A{
       constructor(){this.state=unavailableAudio?'suspended':'running';this.destination={};this.currentTime=0}
       createOscillator(){
        const note={frequency:{setValueAtTime(v){note.hz=v}},connect(){},disconnect(){},start(at){window.reviewNotes.push({hz:note.hz,at})},stop(){}};
        return note;
       }
       createGain(){return {gain:{setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},disconnect(){}}}
       resume(){return unavailableAudio?new Promise(()=>{}):Promise.resolve()}
     }
     Object.defineProperty(window,'AudioContext',{configurable:true,value:A});
   }
   const marks={};window.reviewMarks=marks;
   const watch=new MutationObserver(()=>{
     for(const screen of ['incoming','active']) if(!marks[screen]&&document.querySelector(`main[data-call-screen="${screen}"]`))marks[screen]=performance.now();
   });
   watch.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['data-call-screen']});
 },{standalone,cast,fresh,unavailableAudio,look:look?looks[cast]:null,trackMedia,holdRing});
 assert.ok((await page.goto(source,{waitUntil:'domcontentloaded'}))?.ok());
 return {ctx,page,errors};
}
const incoming=page=>page.locator('main[data-call-screen=incoming]');
const active=page=>page.locator('main[data-call-screen=active]');
async function tapRing(page,name){
 const control=incoming(page).getByRole('button',{name,exact:true});
 const box=await control.boundingBox({timeout:4000});
 assert.ok(box);
 await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
}
async function snapshot(page,name){
 const png=await page.screenshot({scale:'css'});
 const frame=sharp(png);
 const {width,height}=await frame.metadata();
 assert.deepEqual([width,height],[390,844]);
 await frame.webp({quality:95}).toFile(out+'/'+name+'.webp');
}
try{
 await mkdir(out,{recursive:true});
 for(const [cast,name] of [['female','Міра'],['male','Марко']]){
   const {ctx,page,errors}=await open({cast,look:true});
   await expect(incoming(page).getByRole('heading',{name})).toBeVisible({timeout:15000});
   await expect(incoming(page).getByRole('button',{name:'Відповісти',exact:true})).toBeVisible();
   await expect(incoming(page).getByRole('button',{name:'Відхилити',exact:true})).toBeVisible();
   const {id,top,hair}=looks[cast];
   const poster=await page.locator('.incoming-photo').getAttribute('src');
   assert.ok(new URL(poster).pathname.endsWith('/posters/current/'+id+'-'+top+'-'+hair+'.webp'),poster);
   await expect.poll(()=>page.locator('.incoming-photo').evaluate(n=>n.complete&&n.naturalWidth>0)).toBe(true);
   await expect(active(page)).toHaveCount(0);
   await snapshot(page,cast+'-incoming');
   await expect(active(page)).toBeVisible({timeout:20000}).catch(async e=>{console.error(await page.evaluate(()=>({hidden:document.hidden,marks:window.reviewMarks,screen:document.querySelector("main[data-call-screen]")?.dataset.callScreen})),errors);throw e});
   const elapsed=await page.evaluate(()=>window.reviewMarks.active-window.reviewMarks.incoming);
   assert.ok(elapsed>=1440,elapsed);
   await expect(active(page).locator('.video-call-caption')).toContainText('Привіт');
   await expect(page.locator(`[data-avatar-ready=true][data-call-backdrop="${id}"][data-call-top="${top}"][data-call-hair="${hair}"] canvas`)).toBeVisible({timeout:60000});
   await snapshot(page,cast+'-answered');
   console.log(`${name}: answered after ${Math.round(elapsed)} ms, greeting visible`);
   assert.deepEqual(errors,[]);
   await ctx.close();
 }
 {
  // Screenshot capture can block the renderer. Measure the natural transition
  // separately, with a suspended context that never grants autoplay.
  const {ctx,page,errors}=await open({unavailableAudio:true});
  await expect(incoming(page)).toBeVisible({timeout:15000});
  await expect(active(page)).toBeVisible({timeout:20000}).catch(async e=>{console.error(await page.evaluate(()=>({hidden:document.hidden,marks:window.reviewMarks,screen:document.querySelector("main[data-call-screen]")?.dataset.callScreen})),errors);throw e});
  const elapsed=await page.evaluate(()=>window.reviewMarks.active-window.reviewMarks.incoming);
  const ringTimer=await page.evaluate(()=>window.reviewRingTimers.find(t=>t.fired!==undefined));
  assert.equal(ringTimer?.delay,1500);
  assert.ok(ringTimer.fired-ringTimer.scheduled>=1450,JSON.stringify(ringTimer));
  assert.ok(elapsed>=1450&&elapsed<=3500,elapsed);
  assert.equal(await page.evaluate(()=>window.reviewNotes.length),0);
  await expect(active(page).locator('.video-call-caption')).toContainText('Привіт');
  console.log(`No audio permission: ${Math.round(elapsed)} ms, zero notes, visible greeting`);
  assert.deepEqual(errors,[]);await ctx.close();
 }
 {
  const {ctx,page,errors}=await open({cast:'male',holdRing:true});
  await expect(incoming(page)).toBeVisible({timeout:15000});
  await tapRing(page,'Відповісти');
  await expect(active(page)).toBeVisible({timeout:20000}).catch(async e=>{console.error(await page.evaluate(()=>({hidden:document.hidden,marks:window.reviewMarks,screen:document.querySelector("main[data-call-screen]")?.dataset.callScreen})),errors);throw e});
  const timer=await page.evaluate(()=>window.manualRing);
  assert.ok(timer.scheduled&&timer.cancelled&&!timer.fired,JSON.stringify(timer));
  console.log('Manual answer: trusted touch cancelled the auto-answer timer');
  await expect(active(page).locator('.video-call-caption')).toContainText('Привіт');
  assert.deepEqual(errors,[]);await ctx.close();
 }
 for(const [cast,voice] of [['female','mira'],['male','marko']]){
  const {ctx,page,errors}=await open({cast,trackMedia:true,look:true,holdRing:true});
  await tapRing(page,'Відхилити');
  const ended=page.locator('main[data-call-screen=ended]');
  await expect(ended.getByRole('heading',{name:'Дзвінок завершено'})).toBeVisible();
  await expect(ended.getByRole('status')).toContainText('Добре, наберу пізніше.');
  assert.equal(await page.evaluate(()=>window.reviewMarks.active),undefined);
  const timer=await page.evaluate(()=>window.manualRing);
  assert.ok(timer.scheduled&&timer.cancelled&&!timer.fired,JSON.stringify(timer));
  // Wait past the original auto-answer delay: rejected calls must stay ended.
  await page.waitForTimeout(1600);
  await expect(ended).toBeVisible();
  const urls=await page.evaluate(()=>window.playedDecline);
  assert.equal(urls.length,1);
  assert.match(urls[0],new RegExp(voice+'-decline-uk.*[.]mp3$'));
  const media=await ctx.request.get(urls[0]);
  assert.ok(media.ok()&&(await media.body()).length>3000,'voice asset missing');
  await ended.getByRole('button',{name:'Подзвонити знову'}).tap();
  await expect(active(page)).toBeVisible({timeout:15000});
  await expect(incoming(page)).toHaveCount(0);
  assert.deepEqual(errors,[]);await ctx.close();
  console.log(voice+': declined, correct Piper asset dispatched, redial without incoming');
 }
 {
  const {ctx,page,errors}=await open({standalone:false});
  await expect(active(page)).toBeVisible({timeout:15000});
  await expect(incoming(page)).toHaveCount(0);
  assert.equal(await page.evaluate(()=>window.reviewMarks.incoming),undefined);
  assert.deepEqual(errors,[]);await ctx.close();
 }
 {
  const {ctx,page,errors}=await open({fresh:true});
  await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
  await page.getByRole('button',{name:'Міра',exact:true}).tap();
  await expect(incoming(page)).toBeVisible();
  await expect(active(page)).toBeVisible({timeout:20000}).catch(async e=>{console.error(await page.evaluate(()=>({hidden:document.hidden,marks:window.reviewMarks,screen:document.querySelector("main[data-call-screen]")?.dataset.callScreen})),errors);throw e});
  assert.deepEqual(errors,[]);await ctx.close();
 }
}finally{await browser.close()}
