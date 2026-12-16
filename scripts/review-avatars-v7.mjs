import {chromium,devices,expect} from '@playwright/test';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import sharp from 'sharp';

const output=process.env.REVIEW_OUTPUT||'status/review/avatars-v7';
const url=process.env.REVIEW_URL||'http://127.0.0.1:4175/';
const assets=process.env.REVIEW_ASSETS;
const order=['happy','sad','surprised','thoughtful'];
await mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
const report={viewport:[390,844],devicePixelRatio:3,renderedBacking:[1170,2532],deliveredDimensions:[390,844],
  source:assets?'Production GLBs in the running Vite game':'Source GLBs in the running Vite game',avatars:{}};

try{
 for(const [id,name] of [['mira','Міра'],['marko','Марко']]){
  const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:3,locale:'uk-UA',serviceWorkers:'block'});
  const faults=[];
  page.on('pageerror',e=>faults.push(String(e)));
  if(process.env.REVIEW_DEBUG)page.on('console',m=>console.log(id,m.type(),m.text()));
  let bytes;
  if(assets){
   bytes=await readFile(assets+'/'+id+'.glb');
   await page.route(/\/avatars\/(?:mira|marko)\.glb(?:\?.*)?$/,route=>route.fulfill({body:bytes,contentType:'model/gltf-binary'}));
  }
  await page.addInitScript(()=>{
    Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text}}});
    Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
      resume(){},getVoices(){return [{lang:'uk-UA'}]},cancel(){},speak(u){if(u.volume===0)return;u.onstart?.();setTimeout(()=>u.onend?.(),240)},
    }});
  });
  await page.route(/\/src\/TalkingHeadScene\.jsx(?:\?.*)?$/,async route=>{
   const response=await route.fetch();
   const marker='bridge.current = api;';
   let text=await response.text();
   if(!text.includes(marker))throw Error('Dev review hook changed');
   text=text.replace(marker,marker+'window.__v7Review={api,head};');
   await route.fulfill({response,body:text});
  });
  await page.goto(url);
  const btn=n=>page.getByRole('button',{name:n,exact:true});
  await btn('Мені є 18').tap();await btn(name).tap();
  await expect(page.locator('[data-avatar-ready=true] canvas')).toBeVisible({timeout:40000});
  await page.waitForFunction(()=>window.__v7Review?.head.viewName==='head'&&window.__v7Review.head.cameraClock===1000,undefined,{timeout:35000});
  const data={frames:{},expectedMoodSequence:order,productionSha256:bytes&&createHash('sha256').update(bytes).digest('hex')};
  async function mood(name){
   const key=name==='thoughtful'?'thinking':name;
   await page.evaluate(m=>window.__v7Review.api.setState(m==='thinking'?'thinking':'idle',{mood:m},false),key);
   await page.waitForFunction(m=>{
    const h=window.__v7Review.head;
    if(h.moodName!==m||h.getValue('eyeBlinkLeft')>.30||h.getValue('eyeBlinkRight')>.30)return false;
    return ['callJoyV7','callSadV7','callSurpriseV7','callThoughtV7'].every(k=>{
     const status=h.mtAvatar[k];
     return status?.ms.length&&Math.abs(h.getValue(k)-h.mood.baseline[k])<.025;
    });
   },key,{timeout:18000});
  }
  async function capture(frame){
   const evidence=await page.evaluate(()=>{
    const {head}=window.__v7Review;
    const r=head.renderer,adaptive=r.getPixelRatio();
    const keys=['callJoyV7','callSadV7','callSurpriseV7','callThoughtV7'];
    window.__v7Restore=adaptive;
    cancelAnimationFrame(head._raf);
    head.isRunning=false;
    r.setPixelRatio(devicePixelRatio);
    r.render(head.scene,head.camera);
    const active=Object.fromEntries(keys.map(k=>{
     const s=head.mtAvatar[k];return [k,{weight:s.applied,declared:s.baseline,meshes:s.ms.length,
      influences:s.ms.map((values,i)=>values[s.is[i]])}];
    }));
    return {mood:head.moodName,active,devicePixelRatio,adaptive,backing:[r.domElement.width,r.domElement.height],
       eyes:{down:head.getValue('eyesLookDown'),up:head.getValue('eyesLookUp'),left:head.getValue('eyeLookOutRight'),right:head.getValue('eyeLookOutLeft')},
       jaw:head.getValue('jawOpen')};
   });
   expect(evidence.devicePixelRatio).toBe(3);
   expect(evidence.backing).toEqual([1170,2532]);
   const pixels=await page.screenshot({type:'png',scale:'device'});
   expect((await sharp(pixels).metadata()).width).toBe(1170);
   expect((await sharp(pixels).metadata()).height).toBe(2532);
   await sharp(pixels).resize(390,844,{kernel:'lanczos3'}).jpeg({quality:94,mozjpeg:true}).toFile(output+'/'+id+'-'+frame+'.jpg');
   data.frames[frame]=evidence;
   await page.evaluate(()=>{
    const h=window.__v7Review.head;h.renderer.setPixelRatio(window.__v7Restore);
    h.start();
   });
  }
  await mood('neutral');
  await capture('front');
  for(const name of order){await mood(name);await capture('mood-'+name);}
  expect(faults).toEqual([]);
  report.avatars[id]=data;
  await page.close();
 }
 await writeFile(output+'/review.json',JSON.stringify(report,null,2)+'\n');
 console.log('Verified four real TalkingHead moods and five game frames at DPR 3 per avatar.');
}finally{await browser.close();}
