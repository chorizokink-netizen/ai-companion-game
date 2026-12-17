import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {devices,expect,webkit} from '@playwright/test';

const url=process.env.QA_URL??'https://chorizokink-netizen.github.io/ai-companion-game/';
const out=process.env.QA_OUTPUT??'status/review/qa-full';
const scenes={female:{avatar:'Міра',top:'sweater',hair:'low-ponytail',room:'kitchen',backdrop:'mira-kitchen'},male:{avatar:'Марко',top:'hoodie',hair:'side-sweep',room:'loggia',backdrop:'marko-loggia'}};
const phrases=['Мене звати Олена','Я дуже втомилася','Ця робота забирає час','Мені сумно','Через дощ не вийшла надвір','Я люблю джаз','Пам’ятаєш, що я люблю?','Кіт заснув на стільці','Я зібрала робота','Як мене звати?'];
const wantScreens=process.env.QA_SHOTS_390==='1';
const selectedProfile=process.env.QA_PROFILE;
const selectedMode=process.env.QA_MODE;
const standalone=process.env.QA_PWA==='1';
const browser=await webkit.launch(process.env.QA_PROXY?{proxy:{server:process.env.QA_PROXY}}:{});
const results=[];
try{
 for(const [profile,device,hour,period] of [['iphone13','iPhone 13',10,'day'],['iphone-se','iPhone SE',20,'evening']]){
  if(selectedProfile&&profile!==selectedProfile)continue;
  for(const mode of ['text','voice']){
   if(selectedMode&&mode!==selectedMode)continue;
   const context=await browser.newContext({...devices[device],...(wantScreens?{viewport:{width:390,height:844},screen:{width:390,height:844}}:{}),locale:'uk-UA',timezoneId:'Europe/Warsaw',serviceWorkers:'allow'});
   await context.addInitScript(standalone=>{
    if(standalone)Object.defineProperty(navigator,'standalone',{configurable:true,value:true});
    let active,timer;
    window.qaSpoken=[];
    Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text}}});
    Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{resume(){},getVoices(){return [{lang:'uk-UA'}]},cancel(){clearTimeout(timer)},speak(item){if(item.volume===0)return;window.qaSpoken.push(item.text);queueMicrotask(()=>item.onstart?.());timer=setTimeout(()=>item.onend?.(),35)}}});
    window.webkitSpeechRecognition=class {
     start(){active=this;this.results=[];setTimeout(()=>this.onstart?.(),0)}
     abort(){if(active===this)active=null}
     stop(){this.abort()}
    };
    window.qaRecognize=text=>{
     if(!active?.onresult)throw new Error('Recognition stub is not listening');
     const current=active;
     current.onspeechstart?.();
     const entry=Object.assign([{transcript:text,confidence:1}],{isFinal:true});
     const resultIndex=current.results.push(entry)-1;
     current.onspeechend?.();
     current.onresult({resultIndex,results:current.results});
     return current.lang;
    };
   },standalone);
   const errors=[],badResponses=[],api=[],replies=[];
   let page=await context.newPage();
   const fixed=new Date(`2026-12-17T${String(hour-1).padStart(2,'0')}:00:00Z`);
   const monitor=async p=>{
    p.on('pageerror',e=>errors.push(String(e)));
    p.on('request',req=>{if(/\/api\//.test(new URL(req.url()).pathname))api.push(req.url())});
    p.on('response',resp=>{if(resp.status()>=400)badResponses.push([resp.status(),resp.url()])});
    await p.clock.setFixedTime(fixed);
   };
   await monitor(page);
   const button=name=>page.getByRole('button',{name,exact:true});
   const surface=()=>button('Керування дзвінком');
   const caption=()=>page.locator('.video-call-caption p');
   const scene=()=>page.locator('[data-call-scene][data-avatar-ready=true]');
   const screenshot=async name=>{
    if(process.env.QA_NO_SHOTS==='1')return;
    const dir=out+'/'+profile+'/'+mode;
    await mkdir(dir,{recursive:true});
    await page.screenshot({path:dir+'/'+name+'.png',scale:'css',timeout:15000});
   };
   const showMenu=async()=>{if(!await button('Кімната').isVisible())await surface().tap();await expect(button('Кімната')).toBeVisible();
    if(!process.env.QA_BASELINE){
      const rows=await page.locator('.call-appearance-actions button').evaluateAll(nodes=>[...new Set(nodes.map(n=>Math.round(n.getBoundingClientRect().top)))]);
      assert.equal(rows.length,1,'appearance controls must stay on one row');
    }
   };
   const assertScene=async(gender,custom=false)=>{
    const choice=scenes[gender];
    await expect(page.locator('main[data-call-screen=active]')).toHaveAttribute('data-call-companion',gender);
    await expect(scene().locator('canvas')).toBeVisible({timeout:60000});
    const label=custom?choice.backdrop:gender==='male'?'marko':'mira';
    await expect(scene()).toHaveAttribute('data-call-backdrop',label+'-'+period,{timeout:15000});
    if(custom){
     await expect(scene()).toHaveAttribute('data-call-top',choice.top,{timeout:15000});
     await expect(scene()).toHaveAttribute('data-call-hair',choice.hair,{timeout:15000});
    }
   };
   const chooseSet=async gender=>{
    const choice=scenes[gender];
    const canvas=await scene().locator('canvas').elementHandle();
    for(const [menu,selector,value,attr,step] of [
     ['Одяг','data-call-top-option',choice.top,'data-call-top','одяг'],
     ['Зачіска','data-call-hair-option',choice.hair,'data-call-hair','зачіска'],
     ['Кімната','data-call-room-option',choice.room,'data-call-backdrop','кімната'],
    ]){
     await showMenu();
     const toggle=button(menu);
     if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.tap();
     const picker=page.getByRole('group',{name:menu});
     await expect(picker.getByRole('button')).toHaveCount(menu==='Кімната'?2:3);
     await screenshot(gender+'-'+step+'-menu');
     const label=menu==='Зачіска'?(gender==='female'?'Низький хвіст':'Чубчик набік'):null;
     const option=label?picker.getByRole('button',{name:label,exact:true}):picker.locator(`[${selector}="${value}"]`);
     await option.tap();
     await expect(scene()).toHaveAttribute(attr,menu==='Кімната'?choice.backdrop+'-'+period:value,{timeout:20000});
     assert.equal(await scene().locator('canvas').evaluate((node,initial)=>node===initial,canvas),true,step);
     await screenshot(gender+'-'+step+'-applied');
    }
   };
   assert.ok((await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000}))?.ok());
   await expect(button('Мені є 18')).toBeEnabled({timeout:20000});
   const ageHeight=await page.evaluate(()=>window.innerHeight);
   const ageBox=await button('Мені немає 18').boundingBox();
   const ageFits=ageBox.y+ageBox.height<=ageHeight;
   if(process.env.QA_BASELINE)console.log(JSON.stringify({profile,mode,ageFits}));
   else assert.ok(ageFits,'both age choices must be visible without scrolling');
   await screenshot('00-age');
   await button('Мені є 18').tap();
   await expect(button('Міра')).toBeVisible({timeout:30000});
   await screenshot('01-character');
   const initial=profile==='iphone13'?'female':'male';
   const other=initial==='female'?'male':'female';
   await button(scenes[initial].avatar).tap();
   if(standalone)await expect(page.locator('main[data-call-screen=incoming]')).toBeVisible();
   await expect(page.locator('main[data-call-screen=active]')).toBeVisible({timeout:20000});
   await expect(caption()).toHaveText(/як (?:до тебе звертатися|звати)/iu,{timeout:15000});
   await assertScene(initial);
   if(process.env.QA_BASELINE){
    const greeting=await page.evaluate(()=>window.qaSpoken[0]??null);
    console.log(JSON.stringify({profile,mode,baselineGreeting:greeting,baselineCaption:await page.locator('.local-dialog-caption').count()}));
   }else{
    await expect.poll(()=>page.evaluate(()=>window.qaSpoken[0]??'')).toMatch(/^Привіт/u);
    await expect(page.locator('.local-dialog-caption')).toContainText('Привіт');
   }
   await screenshot('02-greeting');
   if(mode==='voice'){
    await showMenu();
    await button('Увімкнути мікрофон').tap();
    if(await page.getByRole('dialog',{name:'Мікрофон для розмови'}).isVisible())await page.getByRole('button',{name:'Дозволити мікрофон',exact:true}).tap();
    await expect(button('Вимкнути мікрофон')).toBeVisible();
    await screenshot('03-mic-enabled');
   }
   for(const [i,phrase] of phrases.entries()){
    const last=await caption().textContent();
    if(mode==='text'){
     const write=button('Написати повідомлення');
     if(!await write.isVisible())await surface().tap();
     await write.tap();
     await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill(phrase);
     await button('Надіслати повідомлення').tap();
    }else{
     assert.equal(await page.evaluate(text=>window.qaRecognize(text),phrase),'uk-UA');
    }
    await expect.poll(()=>caption().textContent()).not.toBe(last);
    const reply=await caption().textContent();
    assert.ok(reply?.length>8);
    await expect.poll(()=>page.evaluate(()=>window.qaSpoken.at(-1))).toBe(reply);
    if(mode==='text')await expect(caption()).toBeVisible();
    await expect(page.locator('main[data-call-screen=active]')).not.toHaveAttribute('data-call-phase','speaking');
    replies.push(reply);
    await screenshot('dialog-'+String(i+1).padStart(2,'0'));
   }
   console.log(JSON.stringify({profile,mode,replies}));
   assert.equal(replies.at(-1),'Тебе звати Олена.');
   assert.match(replies[6],/«Я люблю джаз»/u);
   if(!process.env.QA_BASELINE){
    assert.match(replies[7],/котів|котик|коту|кіт|котяч/iu);
    assert.doesNotMatch(replies[8],/робоч|на роботі|дедлайн/iu);
   }
   if(mode==='voice'){
    await showMenu();
    await button('Вимкнути мікрофон').tap();
   }
   await chooseSet(initial);
   await showMenu();
   await screenshot('04-main-menu');
   await button('Перемкнути співрозмовника: '+scenes[other].avatar).tap();
   await assertScene(other);
   await screenshot('05-switched-character');
   await chooseSet(other);
   await showMenu();
   await button('Завершити дзвінок').tap();
   await expect(page.getByRole('heading',{name:'Дзвінок завершено'})).toBeVisible();
   const titleBox=await page.getByRole('heading',{name:'Дзвінок завершено'}).boundingBox();
   const settingsBox=await button('Налаштування').boundingBox();
   const separated=titleBox.y>=settingsBox.y+settingsBox.height;
   if(process.env.QA_BASELINE)console.log(JSON.stringify({profile,mode,endedHeadingClear:separated}));
   else assert.ok(separated,'end title must be below settings');
   await screenshot('06-ended');
   await button('Подзвонити знову').tap();
   await assertScene(other,true);
   await expect(caption()).toContainText('Олена');
   await screenshot('07-redial');
   await page.close();
   page=await context.newPage();
   await monitor(page);
   assert.ok((await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000}))?.ok());
   if(standalone){
    await expect(button('Відхилити')).toBeVisible();
    const poster=page.locator('.incoming-photo');
    const expected=scenes[other];
    assert.ok((await poster.getAttribute('src')).includes('/posters/current/'+expected.backdrop+'-'+period+'-'+expected.top+'-'+expected.hair+'.webp'));
    await expect.poll(()=>poster.evaluate(n=>n.complete&&n.naturalWidth>0)).toBe(true);
   }
   await assertScene(other,true);
   await expect(caption()).toContainText('Олена');
   await screenshot('08-reopened');
   await showMenu();
   await button('Перемкнути співрозмовника: '+scenes[initial].avatar).tap();
   await assertScene(initial,true);
   await screenshot('09-reopened-other');
   await page.waitForTimeout(2250);
   await screenshot('10-settled');
   if(!process.env.QA_BASELINE)await expect(page.locator('.local-dialog-caption')).toContainText('Олена');
   const stored=await page.evaluate(()=>Object.fromEntries(Object.entries(localStorage).filter(([key])=>/^tykho:(age|avatar|call-(room|hair|top)|local-dialog-name)/.test(key))));
   assert.equal(stored['tykho:local-dialog-name'],'Олена');
   assert.deepEqual(errors,[]);
   assert.deepEqual(api,[]);
   console.log(JSON.stringify({profile,mode,status:'pass',badResponses,stored}));
   results.push({profile,mode,replies,badResponses});
   await context.close();
  }
  if(!selectedMode)assert.deepEqual(results.at(-2).replies,results.at(-1).replies);
 }
}finally{await browser.close()}
