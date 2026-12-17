import assert from 'node:assert/strict';
import {chromium,devices,expect} from '@playwright/test';

const url=process.env.REVIEW_URL||'https://chorizokink-netizen.github.io/ai-companion-game/';
const proxy=process.env.REVIEW_PROXY;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN,args:[
 ...(proxy?['--proxy-server='+proxy]:[]),'--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
try{
 for(const [name,gender] of [['Міра','female'],['Марко','male']]){
  const page=await browser.newPage({...devices['iPhone 13'],locale:'uk-UA',timezoneId:'UTC',
     serviceWorkers:'block',ignoreHTTPSErrors:!!proxy});
  await page.addInitScript(()=>{
   localStorage.setItem('tykho:call-output',JSON.stringify({volume:0,muted:true,subtitles:false}));
  });
  const errors=[];
  page.on('pageerror',err=>errors.push(String(err)));
  page.on('console',msg=>{if(/shader error|avatar failed/i.test(msg.text()))errors.push(msg.text())});
  const bundle=page.waitForResponse(r=>/\/assets\/call-alive-details-[\w-]+\.js(?:\?|$)/.test(r.url())&&r.ok(),{timeout:60000});
  const b=n=>page.getByRole('button',{name:n,exact:true});
  assert((await page.goto(url,{waitUntil:'domcontentloaded'}))?.ok());
  await b('Мені є 18').tap();await b(name).tap();
  const canvas=page.locator(`[data-call-companion="${gender}"] [data-avatar-variant="rb"][data-avatar-ready="true"] canvas`);
  await expect(canvas).toBeVisible({timeout:60000});
  const resolved=await bundle;
  assert((await resolved.text()).includes('callHairClearance'),'Active Pages chunk lacks the hair deformation');
  const first=await canvas.evaluate(c=>c.__callRenderedFrames??0);
  const cdp=await page.context().newCDPSession(page);
  for(const [type,x,y] of [['touchStart',210,350],['touchMove',170,365],['touchMove',125,380],['touchEnd',0,0]]){
   await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
   await page.waitForTimeout(100);
  }
  await expect.poll(()=>canvas.evaluate(c=>c.__callRenderedFrames??0),{timeout:10000}).toBeGreaterThan(first+6);
  assert.deepEqual(errors,[]);
  console.log(name,resolved.url(),'live Rocketbox and swipe still rendering');
  await page.close();
 }
}finally{await browser.close()}
