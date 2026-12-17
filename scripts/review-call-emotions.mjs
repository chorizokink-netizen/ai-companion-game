/** Six consecutive mobile samples per expression, from the actual call canvas.
 * Run against Vite --mode review. Fixture replies replace dialogue text only. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium,devices,expect} from '@playwright/test';
import sharp from 'sharp';

const cases={
 joy:['У мене є хороша новина.','Ура! Це чудова новина, я радію разом із тобою. Розкажи мені більше про цей момент.','happy'],
 empathy:['День був непростий.','Мені дуже шкода, що тобі зараз так важко. Можеш розповісти мені все у своєму темпі.','sad'],
 surprise:['Уяви собі, що сталося.','Ого, я цього зовсім не очікувала. Розкажи, що було далі.','surprised'],
 thought:['Я не знаю, що обрати. Допоможи мені подумати.','Почнімо з того, що для тебе має значення. Назвімо по одному плюсу кожного варіанта.','thinking'],
};
const url=process.env.REVIEW_URL||'http://127.0.0.1:4263/';
const output=process.env.REVIEW_OUTPUT||'status/review/emotions';
const viewport={width:390,height:844},dpr=3;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']});
const report={client:'Chromium iPhone 13 viewport emulation',clock:'Actual call/audio events, expression sampling stepped at 400 ms for reproducible render frames',viewport:[390,844],dpr,stepMs:400,casts:{}};
await mkdir(output,{recursive:true});
try {
 for(const [cast,gender] of [['mira','female'],['marko','male']].filter(([cast])=>!process.env.CAST||process.env.CAST===cast)){
  const page=await browser.newPage({...devices['iPhone 13'],viewport,screen:viewport,deviceScaleFactor:dpr,locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
  const faults=[];
  page.on('pageerror',err=>{faults.push(String(err));console.error(err)});
  page.on('console',m=>{if(/avatar failed|shader error/i.test(m.text())){faults.push(m.text());console.error(m.text())}});
  await page.addInitScript(cast=>{
   Date.prototype.getHours=()=>cast==='mira'?12:19;
   window.__portraitProfileSettings={ratio:1,fixed:true,idleProbe:true};
   const state=window.captureEmotion={head:null,arm:null,photos:[]};
   const composed=document.createElement('canvas'),ctx=composed.getContext('2d',{alpha:false});
   const background=document.createElement('canvas'),bg=background.getContext('2d',{alpha:false});
   composed.width=background.width=1170;composed.height=background.height=2532;
   let src;
   window.__emotionReviewStart=(kind,now)=>{
    const arm=state.arm;
    if(arm&&arm.start==null&&(kind==='thought')===(arm.kind==='thought'))arm.start=now;
   };
   window.__emotionReviewTime=now=>{
    const arm=state.arm;
    return arm?.start!=null&&state.photos.length<6 ? arm.start+400*state.photos.length : now;
   };
   window.__callEmotionReviewFrame=(head,canvas,node,now)=>{
    state.head=head;
    const arm=state.arm,face=canvas.__callFaceLife,expression=face?.expression;
    if(!arm||arm.start==null||!expression||canvas.width!==1170||canvas.height!==2532||state.photos.length>=6)return;
    const room=node.parentElement.querySelector('.talking-head-room:not([data-room-staged])');
    if(!room?.complete||!room.naturalWidth)return;
    const actualMs=400*state.photos.length;
    const wallMs=+(now-arm.start).toFixed(1);
    if(actualMs===0&&expression.kind!==arm.kind)return;
    if(src!==room.currentSrc){
      const cover=Math.max(1170/room.naturalWidth,2532/room.naturalHeight);
      const w=room.naturalWidth*cover,h=room.naturalHeight*cover;
      bg.drawImage(room,(1170-w)/2,(2532-h)/2,w,h);src=room.currentSrc;
    }
    ctx.drawImage(background,0,0);ctx.drawImage(canvas,0,0);
    const saved=new Promise((yes,no)=>composed.toBlob(blob=>blob?yes(blob):no(Error('WebP encoding failed')),'image/webp',.79));
    state.photos.push({saved,meta:{targetMs:actualMs,actualMs,wallMs,draw:canvas.__callRenderedFrames,expression,phase:canvas.__callIdleGuard?.phase,lip:canvas.__callMouthProbe,blink:canvas.__callBlink,actual:Object.fromEntries(Object.keys(expression.morphs).map(k=>[k,head.getValue(k)??0]))}});
   };
  },cast);
  await page.route(/\/src\/TalkingHeadScene\.jsx(?:\?.*)?$/,async route=>{
   const response=await route.fetch(),source=await response.text();
   const speech=/emotions\.speak\(text,\s*mood,\s*style,\s*now,\s*duration\);/;
   const thought=/think:\s*\(\)\s*=>\s*emotions\?\.think\(performance\.now\(\)\),/;
   const actualSample=/emotions\.sample\(now,\s*reduce\.matches\)/;
   assert(speech.test(source)&&thought.test(source)&&actualSample.test(source));
   await route.fulfill({response,body:source
    .replace(speech,match=>match+'window.__emotionReviewStart?.("speech",now);')
    .replace(thought,'think:()=>{const t=performance.now();emotions?.think(t);window.__emotionReviewStart?.("thought",t)},')
    .replace(actualSample,'emotions.sample(window.__emotionReviewTime?.(now)??now,reduce.matches)')});
  });
  await page.route(/\/src\/ai\/local-dialog\.js(?:\?.*)?$/,async route=>{
   const response=await route.fetch(),source=await response.text(),marker='reply(input){';
   assert(source.includes(marker));
   const fixtures=Object.fromEntries(Object.values(cases).map(([input,text,mood])=>[input,{text:cast==='marko'?text.replace('очікувала','очікував'):text,reaction:{mood}}]));
   const replacement=marker+'const reviewFixture='+JSON.stringify(fixtures)+';if(Object.hasOwn(reviewFixture,input))return reviewFixture[input];';
   await route.fulfill({response,body:source.replace(marker,replacement)});
  });
  const button=name=>page.getByRole('button',{name,exact:true});
  await page.goto(url);
  await button('Мені є 18').tap();
  await page.locator('[data-persona="'+gender+'"]').tap();
  const canvas=page.locator('[data-avatar-variant="rb"][data-avatar-ready="true"] canvas');
  await expect(canvas).toBeVisible({timeout:60000});
  await expect.poll(()=>canvas.evaluate(c=>c.__callHeadFramed),{timeout:30000}).toBe(true);
  await page.locator('.talking-head-room:not([data-room-staged])').evaluate(el=>el.decode());
  const surface=button('Керування дзвінком'),menu=page.locator('#clean-call-controls');
  await surface.tap();
  const marks=()=>page.evaluate(()=>performance.getEntriesByName('tykho:local-voice-start').map(e=>e.detail));
  await expect.poll(async()=> (await marks())[0]?.source,{timeout:40000}).toBe('bundled');
  await page.waitForTimeout(4600);
  await page.evaluate(()=>window.captureEmotion.head.renderer.setPixelRatio(3));
  await page.waitForFunction(()=>document.querySelector('[data-avatar-variant=rb] canvas')?.width===1170);
  await page.waitForTimeout(3000); // Let the larger framebuffer compile before the first expression.
  report.casts[cast]={};
  for(const [kind,[input]] of Object.entries(cases)){
   if(!await menu.isVisible())await surface.tap();
   await button('Написати повідомлення').tap();
   await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill(input);
   await page.evaluate(kind=>{
    const s=window.captureEmotion;
    s.arm={kind};s.photos=[];
   },kind);
   const from=(await marks()).length;
   console.log(cast,kind,'trigger');
   await button('Надіслати повідомлення').tap();
   await page.waitForFunction(()=>window.captureEmotion.photos.length===6,undefined,{timeout:65000});
   const frames=await page.evaluate(async()=>{
    const s=window.captureEmotion;s.arm=null;
    return await Promise.all(s.photos.map(async({meta,saved})=>{
     const blob=await saved;
     const data=await new Promise((ok,no)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=no;reader.readAsDataURL(blob)});
     return {meta,data};}));
   });
   await expect.poll(async()=> (await marks()).slice(from)[0]?.source,{timeout:55000}).toBe('piper');
   const records=[];
   for(const [{meta,data},i] of frames.map((v,i)=>[v,i])){
    const file=cast+'-'+kind+'-'+String(i+1).padStart(2,'0')+'.webp';
    const raw=Buffer.from(data.split(',')[1],'base64');
    const image=await sharp(raw).webp({quality:79}).toBuffer({resolveWithObject:true});
    assert.deepEqual([image.info.width,image.info.height],[1170,2532]);
    assert(Object.values(meta.expression.morphs).every(x=>x<=.4+1e-8));
    await writeFile(output+'/'+file,image.data);
    records.push({file,...meta,sha256:createHash('sha256').update(image.data).digest('hex')});
   }
   assert(records.every((entry,i)=>i===0||entry.draw>records[i-1].draw),JSON.stringify(records.map(r=>r.actualMs)));
   assert(records.every((r,i)=>r.actualMs===i*400));
   assert(records.some(entry=>entry.expression.kind===kind&&Object.values(entry.expression.morphs).some(x=>x>.04)));
   report.casts[cast][kind]={audio:(await marks()).slice(from)[0],frames:records};
   await writeFile(output+'/capture-audit.json',JSON.stringify(report,null,2)+'\n');
   console.log(cast,kind,records.map(r=>r.actualMs));
   await page.waitForTimeout(4600);
  }
  assert.deepEqual(faults,[]);
  await page.close();
 }
}finally{await browser.close()}
