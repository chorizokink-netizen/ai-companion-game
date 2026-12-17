import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {devices,expect,webkit} from '@playwright/test';

const source=process.env.INCOMING_URL??'https://chorizokink-netizen.github.io/ai-companion-game/';
const out=process.env.INCOMING_SHOTS??'status/review/incoming';
const browser=await webkit.launch(process.env.QA_PROXY?{proxy:{server:process.env.QA_PROXY}}:{});
async function open({standalone=true,cast='female',stubAudio=false,fresh=false,unavailableAudio=false}={}){
 const ctx=await browser.newContext({...devices['iPhone 13'],viewport:{width:390,height:844},screen:{width:390,height:844},locale:'uk-UA'});
 const page=await ctx.newPage();const errors=[];
 page.on("console",m=>{if(m.type()==="error")console.error(m.text())});
 page.on('pageerror',err=>errors.push(String(err)));
 await page.addInitScript(({standalone,cast,stubAudio,fresh,unavailableAudio})=>{
   Object.defineProperty(navigator,'standalone',{configurable:true,value:standalone});
   if(!fresh&&!localStorage.getItem('tykho:age')){
     localStorage.setItem('tykho:age','true');
     localStorage.setItem('tykho:avatar',JSON.stringify({gender:cast}));
   }
   if(stubAudio||unavailableAudio){
     window.reviewNotes=[];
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
 },{standalone,cast,stubAudio,fresh,unavailableAudio});
 assert.ok((await page.goto(source,{waitUntil:'domcontentloaded'}))?.ok());
 return {ctx,page,errors};
}
const incoming=page=>page.locator('main[data-call-screen=incoming]');
const active=page=>page.locator('main[data-call-screen=active]');
try{
 await mkdir(out,{recursive:true});
 for(const [cast,name] of [['female','Міра'],['male','Марко']]){
   const {ctx,page,errors}=await open({cast});
   await expect(incoming(page).getByRole('heading',{name})).toBeVisible({timeout:15000});
   await expect(incoming(page).getByRole('button',{name:'Подзвонити'})).toBeVisible();
   await expect(page.locator('.incoming-photo')).toBeVisible();
   await expect.poll(()=>page.locator('.incoming-photo').evaluate(n=>n.complete&&n.naturalWidth>0)).toBe(true);
   await expect(active(page)).toHaveCount(0);
   await page.screenshot({path:`${out}/${cast}-incoming.png`,scale:'css'});
   await expect(active(page)).toBeVisible({timeout:20000}).catch(async e=>{console.error(await page.evaluate(()=>({hidden:document.hidden,marks:window.reviewMarks,screen:document.querySelector("main[data-call-screen]")?.dataset.callScreen})),errors);throw e});
   const elapsed=await page.evaluate(()=>window.reviewMarks.active-window.reviewMarks.incoming);
   assert.ok(elapsed>=1440,elapsed);
   await expect(active(page).locator('.video-call-caption')).toContainText('Привіт');
   await expect(page.locator('[data-avatar-ready=true] canvas')).toBeVisible({timeout:60000});
   await page.screenshot({path:`${out}/${cast}-answered.png`,scale:'css'});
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
  assert.ok(elapsed>=1450&&elapsed<=1850,elapsed);
  assert.equal(await page.evaluate(()=>window.reviewNotes.length),0);
  await expect(active(page).locator('.video-call-caption')).toContainText('Привіт');
  console.log(`No audio permission: ${Math.round(elapsed)} ms, zero notes, visible greeting`);
  assert.deepEqual(errors,[]);await ctx.close();
 }
 {
  const {ctx,page,errors}=await open({cast:'male'});
  await expect(incoming(page)).toBeVisible({timeout:15000});
  await incoming(page).getByRole('button',{name:'Подзвонити'}).tap();
  await expect(active(page)).toBeVisible({timeout:20000}).catch(async e=>{console.error(await page.evaluate(()=>({hidden:document.hidden,marks:window.reviewMarks,screen:document.querySelector("main[data-call-screen]")?.dataset.callScreen})),errors);throw e});
  const elapsed=await page.evaluate(()=>window.reviewMarks.active-window.reviewMarks.incoming);
  assert.ok(elapsed<1440,elapsed);
  await expect(active(page).locator('.video-call-caption')).toContainText('Привіт');
  assert.deepEqual(errors,[]);await ctx.close();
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
