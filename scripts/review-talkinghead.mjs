import {webkit,devices,expect} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
const url=process.env.REVIEW_URL||'http://127.0.0.1:4175/ai-companion-game/';
const out=process.env.REVIEW_OUTPUT||'status/review/talkinghead';
const endpoint='https://talkinghead-fixture.example';
const rate=8000, frames=rate*3, wave=Buffer.alloc(44+frames*2);
wave.write('RIFF',0);wave.writeUInt32LE(wave.length-8,4);wave.write('WAVEfmt ',8);
wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);
wave.writeUInt32LE(rate,24);wave.writeUInt32LE(rate*2,28);wave.writeUInt16LE(2,32);wave.writeUInt16LE(16,34);
wave.write('data',36);wave.writeUInt32LE(frames*2,40);
for(let i=0;i<frames;i++)wave.writeInt16LE(Math.round(Math.sin(i/rate*2*Math.PI*180)*230),44+i*2);
await mkdir(out,{recursive:true});
const browser=await webkit.launch();
try{
 for(const [cast, name] of [['mira','Міра'],['marko','Марко']]){
 const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:1,locale:'uk-UA',serviceWorkers:'block'});
 const errors=[];
 page.on('pageerror',err=>errors.push(err.stack||String(err)));
 page.on('console',message=>{if(process.env.REVIEW_DEBUG)console.log(message.type(),message.text())});
 await page.addInitScript(()=>{
   let pending;
   Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class {constructor(text){this.text=text}}});
   Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
    resume(){},getVoices(){return [{lang:'uk-UA'}]},cancel(){clearTimeout(pending)},
    speak(u){if(u.volume===0)return;u.onstart?.();pending=setTimeout(()=>u.onend?.(),1100)}
   }});
   Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:class {
     start(){setTimeout(()=>this.onstart?.(),0)}
     abort(){this.onend?.()}
   }});
 });
 await page.route(endpoint+'/**',async route=>{
   const request=route.request(),path=new URL(request.url()).pathname;
   const headers={'access-control-allow-origin':new URL(url).origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'Content-Type, Authorization'};
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
   if(path==='/api/health')return route.fulfill({status:200,headers,json:{ok:true,mode:'live'}});
   const opening=request.postDataJSON().message==='Привіт!';
   if(!opening)await new Promise(r=>setTimeout(r,2400));
   const payload=[
    {type:'start',version:1,language:'uk',crisis:false},
    {type:'sentence',seq:0,text:opening?'Привіт! Як пройшов твій день?':'Розкажи ще. Мені цікаво, що ти помітив.'},
    {type:'audio',seq:0,engine:'fixture',audio:{mimeType:'audio/wav',base64:wave.toString('base64')},
    talkingHead:{visemes:['viseme_aa', 'viseme_E', 'viseme_I', 'viseme_PP', 'viseme_O'],vtimes:[0, 750, 1250, 1800, 2400],vdurations:[750, 500, 550, 600, 300]}},
    {type:'done',sentences:1,mode:'live'}
   ].map(line=>JSON.stringify(line)).join('\n')+'\n';
   return route.fulfill({status:200,headers,contentType:'application/x-ndjson',body:payload});
 });
 const button=name=>page.getByRole('button',{name,exact:true});
 const active=page.locator('main[data-call-screen=active]');
 const canvas=page.locator('[data-avatar-ready=true] canvas');
 const snap=name=>page.screenshot({path:out+'/'+cast+'-'+name+'.png',scale:'css'});
 await page.goto(url);
 await button('Мені є 18').tap();await button(name).tap();
 await expect(canvas).toBeVisible({timeout:15000});
 await page.waitForFunction(()=>performance.getEntriesByName('tykho:wave-hand-visible').length>0,undefined,{timeout:10000});
 await snap('01-greeting');
 await button('Налаштування').tap();
 await page.getByLabel('Адреса сервера').fill(endpoint);
 await button('Перевірити й зберегти').tap();
 await expect(page.getByRole('dialog').getByRole('status')).toContainText('Сервер підключений');
 await button('Закрити').tap();
 await button('Завершити дзвінок').tap();await button('Подзвонити знову').tap();
 await expect(active).toHaveAttribute('data-call-connection','online');
 await expect(canvas).toBeVisible({timeout:15000});
 await expect(active).not.toHaveAttribute('data-call-phase','speaking',{timeout:6000});
 await button('Увімкнути мікрофон').tap();
    if(await page.getByRole('dialog',{name:'Мікрофон для розмови'}).isVisible())await page.getByRole('button',{name:'Дозволити мікрофон',exact:true}).tap();
 await expect(active).toHaveAttribute('data-call-phase','listening');
 await snap('02-listening');
 await active.getByRole('textbox').fill('Сьогодні я навчився чогось нового.');
 await button('Надіслати повідомлення').tap();
 await expect(page.locator('[data-head-phase=thinking]')).toBeVisible();
 await snap('04-thinking');
 await expect(active).toHaveAttribute('data-call-phase','speaking',{timeout:6000});
 await page.waitForTimeout(300);
 await snap('03-speaking');
 expect(errors).toEqual([]);
 await page.close();
 }
 console.log('Eight 390 × 844 call screenshots saved.');
}finally{await browser.close()}
