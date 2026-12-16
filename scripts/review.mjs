import {chromium,devices,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
const base=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/';
const server=process.env.REVIEW_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{stdio:'inherit'});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']});
const context=await browser.newContext({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:1});
const out=process.env.REVIEW_OUT||'status/review/v2';
const page=await context.newPage();const errors=[];const shots=[];
const requestErrors=[];
page.on('response',res=>{if(res.status()>=400 && res.url().startsWith(base) && /\/models\//.test(res.url()))requestErrors.push(res.status()+' '+res.url())});
const canvas=page.locator('.companion-canvas[data-scene-ready="true"] canvas');
page.on('pageerror',e=>errors.push(String(e)));
async function shot(name, locator){
 await expect(locator).toBeVisible({timeout:15000});
 await expect(canvas).toBeVisible({timeout:30000});
 await page.waitForTimeout(450);
 const box=await page.locator('.stage canvas').boundingBox();
 if(!box||box.width<260||box.height<170)throw Error('Missing 3D viewport: '+name);
 if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error('Horizontal overflow: '+name);
 if(await page.evaluate(()=>innerWidth!==390||innerHeight!==844))throw Error('Wrong viewport dimensions');
 await page.screenshot({path:out+'/'+name+'.jpg',type:'jpeg',quality:90,timeout:30000});
 shots.push(name+'.jpg');
 console.log('Captured',name);
}
async function send(msg){await page.getByRole('textbox',{name:'Повідомлення'}).fill(msg);await page.getByRole('button',{name:'Надіслати'}).click()}
try{
 await mkdir(out,{recursive:true});
 for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break}catch{}await new Promise(r=>setTimeout(r,150))}
 await page.goto(base);
 await expect(page.getByRole('button',{name:'Мені є 18',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Мені немає 18',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('лише якщо');
 await page.getByRole('button',{name:'Мені є 18',exact:true}).click();
 const heading=page.getByRole('button',{name:'01 · Персонаж'});
 const button=name=>page.getByRole('button',{name,exact:true});
 const hair=['Коротка','Набік','Каре','Зібрана'];
 const outfit=['Футболка з лонгслівом','Светр','Класичне','Спортивне'];
 const skin=['Світла','Тепла','Мідна','Темна'];
 const hairColor=['Каштанове','Темне','Мідне','Золотисте'];
 const clothes=['Теракота','Шавлія','Синій','Медовий'];
 const pick=async (name)=>{const b=button(name);await b.click();await expect(b).toHaveAttribute('aria-pressed','true')};
 for(const [gender,slug] of [['Жінка','woman'],['Чоловік','man']]){
  await button('01 · Персонаж').click();
  await pick(gender);
  await pick('Колір шкіри: '+skin[1]);
  await shot('01-'+slug+'-character',heading);
  for(let i=0;i<4;i++){
   await button('01 · Персонаж').click();
   await pick('Колір шкіри: '+skin[i]);
   await button('Обрати стиль').click();
   await pick(hair[i]);await pick(outfit[i]);await pick('Волосся: '+hairColor[i]);await pick('Колір одягу: '+clothes[i]);
   await shot('01-'+slug+'-style-'+(i+1),heading);
  }
 }
 await button('01 · Персонаж').click();
 await pick('Жінка');await pick('Колір шкіри: '+skin[1]);await button('Обрати стиль').click();
 await pick('Каре');await pick('Футболка з лонгслівом');await pick('Волосся: Каштанове');await pick('Колір одягу: Шавлія');
 await expect(button('Увійти до кімнати')).toBeInViewport();
 await button('Увійти до кімнати').click();
 await shot('02-room',page.getByRole('heading',{name:'Міра вдома'}));
 await page.getByRole('button',{name:'Поговорити'}).click();
 await send('Привіт! Мене звати Марко.');
 await expect(page.getByRole('log')).toContainText('Приємно познайомитися, Марко');
 await send('Запам’ятай, що я люблю джаз.');
 await expect(page.getByRole('log')).toContainText('Запам’ятаю, Марко');
 await shot('03-chat',page.getByRole('log'));
 await page.getByRole('button',{name:'Закрити'}).click();
 for(const [i,title,id,action] of [[4,'Вечір кіно','movie','Увімкнути фільм'],[5,'Готуємо разом','cook','Передати ложку'],[6,'Час малювати','paint','Додати колір'],[7,'Настільна гра','game','Зробити хід'],[8,'Чай біля вікна','tea','Чокнутися чашками']]){
  await page.getByRole('button',{name:'Разом',exact:true}).click();
  await page.getByRole('button',{name:new RegExp(title)}).click();
  await shot('0'+i+'-'+id,page.getByRole('heading',{name:title}));
   await page.getByRole('button',{name:action,exact:true}).click();
  if(id==='movie'||id==='tea')await shot('0'+i+'-'+id+'-after',page.getByRole('heading',{name:title}));
  await expect(page.getByRole('button',{name:'Поговорити'})).toBeVisible();
  await page.getByRole('button',{name:'Повернутися до кімнати'}).click();
 }
 await page.reload();await expect(page.getByRole('heading',{name:'Міра вдома'})).toBeVisible();
 await page.getByRole('button',{name:'Поговорити'}).click();await send('Що ти пам’ятаєш?');await expect(page.getByRole('log')).toContainText('я люблю джаз');
 await page.getByRole('button',{name:'Закрити'}).click();await page.getByRole('button',{name:'Налаштування'}).click();await page.getByLabel('Адреса сервера').fill('https://unavailable.example');
 await page.route('https://unavailable.example/**',route=>route.abort());
 await page.getByRole('button',{name:'Зберегти'}).click();await page.getByRole('button',{name:'Закрити'}).click();
 await page.getByRole('button',{name:'Поговорити'}).click();await send('дякую');await expect(page.getByRole('log')).toContainText('Завжди будь ласка, Марко');
 await page.getByRole('button',{name:'Закрити'}).click();
 await page.getByRole('button',{name:'Налаштування'}).click();
 await page.getByRole('button',{name:'Очистити пам’ять'}).click();
 await page.getByRole('button',{name:'Закрити'}).click();
 await page.getByRole('button',{name:'Поговорити'}).click();
 const prior=await page.evaluate(()=>localStorage.getItem('tykho:memory'));
 await send('Я хочу померти.');
 await expect(page.getByRole('link',{name:/112 Негайна/})).toHaveAttribute('href','tel:112');
 await expect(page.getByRole('link',{name:/116 123 Підтримка/})).toHaveAttribute('href','tel:116123');
 await shot('09-safety',page.getByRole('link',{name:/116 123 Підтримка/}));
 if(prior!==await page.evaluate(()=>localStorage.getItem('tykho:memory')))throw Error('Crisis was written to memory');
 if(await page.evaluate(()=>localStorage.getItem('tykho:messages')?.includes('хочу померти')))throw Error('Crisis persisted');
 if(!process.env.REVIEW_URL){
   await page.evaluate(()=>Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('Service worker registration timeout')),12000))]));
   await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller),{timeout:10000}).toBe(true);
   await expect(canvas).toBeVisible({timeout:30000});
   await context.setOffline(true);
   await page.reload();await expect(page.getByRole('heading',{name:'Міра вдома'})).toBeVisible();
   await expect(canvas).toBeVisible({timeout:30000});
 }
 if(errors.length||requestErrors.length)throw Error([...errors,...requestErrors].join('\n'));
 await writeFile(out+'/results.json',JSON.stringify({viewport:[390,844],browser:'Chromium · iPhone 13 viewport emulation (not physical iPhone)',shots,passed:['18+ gate','both adult avatar presets, all hairstyles, outfits and color palettes','3D scene visible on each screen','chat and remembered name/fact','five activities','safety numbers & no crisis storage','API failure fallback',...(!process.env.REVIEW_URL?['PWA offline reload under GitHub project path']:[])],untested:['physical iPhone FPS','Safari mic permission and on-device voices',...(!process.env.REVIEW_URL?['public deployment']:[])]},null,2)+'\n');
 console.log('Verified',shots.length,'screenshots, age gate, storage, safety and offline demo.');
}catch(error){
 console.error('Browser errors:',errors,requestErrors);
 if(process.env.REVIEW_DEBUG)await page.screenshot({path:process.env.REVIEW_DEBUG,type:'jpeg'}).catch(()=>{});
 throw error;
}finally{await browser.close();server?.kill()}
