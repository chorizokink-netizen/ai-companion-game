import assert from 'node:assert/strict';
import {devices,expect,webkit} from '@playwright/test';

const source=process.env.DEMO_DIALOG_URL??'http://127.0.0.1:4189/ai-companion-game/';
const cases=[
 ['Після роботи','Міра','Олена',['Мене звати Олена','Я дуже втомилася','Ця робота забирає час','Наближається дедлайн','Знову робота','Мені сумно','Через дощ не вийшла надвір','Я люблю джаз','Пам’ятаєш, що я люблю?','Сьогодні наллю кави','Хочу приготувати борщ','Мені важко заснути','Кіт заснув на стільці','Як мене звати?','Давай помовчимо']],
 ['Тихий вечір','Марко','Тарас',['Тарас','Мені самотньо','Завтра у мене співбесіда','Пам’ятаєш, що в мене завтра?','Мені тривожно','Маю плани на вихідні','Порадь фільм','Дивився кіно','Хочу послухати музику','Я злюся','Думаю побачитися з другом','Мені нудно','Собака проситься гуляти','Я сьогодні радію','Як мене звати?']],
 ['Малі радощі','Міра','Ніна',['Мене звати Ніна','Ранок почався рано','Нарешті закінчила малювати','Хочу поговорити про сім’ю','Мені радісно','Я люблю піцу','Пам’ятаєш, що я люблю?','Такий спокійний вечір','Дякую тобі','У мене нові стосунки','Додому хочеться','Хочу послухати нову пісню','Фільм був чудовий','Хочу довше спати','Як мене звати?']]
];
const browser=await webkit.launch();
const reports=[];
try{
 for(const [label,avatar,name,messages] of cases){
  const results={};
  for(const mode of ['текст','голос']){
   const context=await browser.newContext({...devices['iPhone 13'],viewport:{width:390,height:844},locale:'uk-UA',serviceWorkers:'block'});
   const page=await context.newPage(),errors=[],network=[];
   page.on('pageerror',error=>errors.push(String(error)));
   page.on('request',req=>{if(/\/api\//.test(new URL(req.url()).pathname))network.push(req.url())});
   await page.addInitScript(()=>{
    const speech=window.demoSpoken=[];
    let active,timer;
    Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text}}});
    Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
      resume(){},getVoices(){return [{lang:'uk-UA'}]},cancel(){clearTimeout(timer)},
      speak(item){if(item.volume===0)return;speech.push(item.text);queueMicrotask(()=>item.onstart?.());timer=setTimeout(()=>item.onend?.(),30)}
    }});
    window.webkitSpeechRecognition=class {
      start(){active=this;this.results=[];setTimeout(()=>this.onstart?.(),0)}
      abort(){if(active===this)active=null}
      stop(){this.abort()}
    };
    window.demoRecognize=text=>{
      if(!active?.onresult)throw new Error('Recognition stub is not listening');
      const current=active;
      current.onspeechstart?.();
      const entry=Object.assign([{transcript:text,confidence:1}],{isFinal:true});
      const resultIndex=current.results.push(entry)-1;
      current.onspeechend?.();
      current.onresult({resultIndex,results:current.results});
      return current.lang;
    };
   });
   const button=name=>page.getByRole('button',{name,exact:true});
   const surface=button('Керування дзвінком'), caption=page.locator('.video-call-caption p');
   const collect=()=>caption.textContent();
   assert.ok((await page.goto(source,{waitUntil:'domcontentloaded'}))?.ok());
   await button('Мені є 18').tap();await button(avatar).tap();
   await expect(page.locator('main[data-call-screen=active]')).toHaveAttribute('data-call-connection','unset');
   await expect(caption).toHaveText(/як (?:до тебе звертатися|звати)/iu);
   await expect(page.locator('[data-avatar-ready=true] canvas')).toBeVisible({timeout:30000});
   await surface.tap();
   if(mode==='голос'){
     await button('Увімкнути мікрофон').tap();
     await page.getByRole('button',{name:'Дозволити мікрофон',exact:true}).tap();
   }
   const rows=[];
   for(const phrase of messages){
    const previous=await collect();
    if(mode==='текст'){
      const write=button('Написати повідомлення');
      if(!await write.isVisible())await surface.tap();
      await write.tap();await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill(phrase);
      await button('Надіслати повідомлення').tap();
    }else{
      assert.equal(await page.evaluate(text=>window.demoRecognize(text),phrase),'uk-UA');
    }
    await expect.poll(collect).not.toBe(previous);
    const reply=await collect();
    assert.ok(reply?.length>8);
    await expect.poll(()=>page.evaluate(()=>window.demoSpoken.at(-1))).toBe(reply);
    if(mode==='текст')await expect(caption).toBeVisible();
    const face=page.locator('[data-head-mood]');
    await expect(face).toHaveAttribute('data-head-mood',/^(neutral|happy|sad|surprised|thinking)$/);
    await expect(face).toHaveAttribute('data-head-gesture',/^(nod|wave|shrug)$/);
    await expect(page.locator('main[data-call-screen=active]')).not.toHaveAttribute('data-call-phase','speaking');
    rows.push(reply);
   }
   assert.match(rows[0],new RegExp(name,'u'));
   assert.ok(rows.some(line=>line.includes('«')&&line.includes('Ти казав')));
   assert.ok(rows.some(line=>line===`Тебе звати ${name}.`));
   assert.equal(await page.evaluate(()=>localStorage.getItem('tykho:local-dialog-name')),name);
   await page.reload({waitUntil:'domcontentloaded'});
   await expect(caption).toHaveText(new RegExp(name,'u'));
   if(label==='Після роботи'&&mode==='голос'){
     await surface.tap();
     await expect.poll(()=>page.evaluate(()=>window.demoSpoken.length),{timeout:12000}).toBeGreaterThanOrEqual(2);
     await expect(caption).not.toHaveText(new RegExp(name,'u'));
   }
   assert.deepEqual(network,[]);
   assert.deepEqual(errors,[]);
   results[mode]=rows;await context.close();
  }
  assert.deepEqual(results['голос'],results['текст'],label);
  reports.push({label,avatar,messages,...results});
 }
}finally{await browser.close()}

const cell=s=>s.replaceAll('|','\\|');
console.log('# Локальний діалог: WebKit\n\n'+
 'Три розмови по 15 вхідних реплік, кожна проведена двічі: через текстове поле та через заглушку \x60webkitSpeechRecognition\x60. '+
 'Разом 90 відповідей; тексти обох режимів збіглися. Профіль iPhone 13, 390×844. '+
 'Розпізнавання з реального мікрофона та системний синтез голосу не перевірялися.\n\n'+
 'Перевірено: активний 3D-кадр, відповіді в браузерному синтезі (заглушка), видимі субтитри для тексту, настрій і жест 3D-аватара для кожної відповіді, ім’я після перезавантаження, згадка факту, нова репліка в паузі, відсутність запитів до API й помилок сторінки.\n\n'+
 'Відтворення: \x60npm run build\x60; \x60REVIEW_PORT=4189 node scripts/review-server.mjs\x60; \x60node scripts/review-local-dialog.mjs\x60.\n');
for(const row of reports){
 console.log('\n## '+row.label+' · '+row.avatar+'\n\n| № | Вхідна репліка | Відповідь (текст і голос) |\n|--:|---|---|');
 row.messages.forEach((value,i)=>console.log(`| ${i+1} | ${cell(value)} | ${cell(row['текст'][i])} |`));
}
