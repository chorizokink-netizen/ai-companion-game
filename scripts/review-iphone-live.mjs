import {webkit,devices,expect} from '@playwright/test';
import {mkdir} from 'node:fs/promises';

const url=process.env.REVIEW_URL||'https://chorizokink-netizen.github.io/ai-companion-game/';
const out=process.env.SCREENSHOT_DIR||'status/review/iphone';
const selected=process.argv.slice(2);
const variants=[
 {id:'iphone13',device:'iPhone 13'},
 {id:'iphone-se',device:'iPhone SE'},
 {id:'capture',device:'iPhone 13',capture:true},
].filter(v=>!selected.length||selected.includes(v.id));
const browser=await webkit.launch({
  ...(process.env.REVIEW_PROXY ? {proxy:{server:process.env.REVIEW_PROXY}} : {}),
});
await mkdir(out,{recursive:true});
const activities=[
 ['Вечір кіно','Увімкнути фільм','05-movie'],
 ['Готуємо разом','Передати ложку','06-cooking'],
 ['Час малювати','Додати колір','07-painting'],
 ['Настільна гра','Зробити хід','08-board-game'],
 ['Чай біля вікна','Чокнутися чашками','09-tea']
];
async function run({id,device,capture}) {
 const options={...devices[device],locale:'uk-UA'};
 delete options.defaultBrowserType;
 if(capture)Object.assign(options,{viewport:{width:390,height:844},deviceScaleFactor:1});
 const context=await browser.newContext(options);
 const page=await context.newPage();
 page.setDefaultTimeout(15000);
 let step='opening',endState='';
 const errors=[],failed=[];
 page.on('pageerror',err=>errors.push(err.message));
 page.on('requestfailed',r=>{if(new URL(r.url()).origin===new URL(url).origin)failed.push(r.failure()?.errorText+': '+r.url());});
 const b=name=>page.getByRole('button',{name,exact:true});
 const say=message=>console.log(JSON.stringify({profile:id,step,message}));
 async function shot(file){
   const metrics=await page.evaluate(()=>{
     const root=document.documentElement;
     const scope=document.querySelector('[role=dialog]')||document;
     return {screen:[innerWidth,innerHeight],scroll:root.scrollWidth,
       clipped:[...scope.querySelectorAll('button,.bubble,h1,h2')].filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+3).map(el=>el.textContent?.trim().slice(0,100))};
   });
   say(metrics);
   expect(metrics.scroll).toBeLessThanOrEqual(options.viewport.width+2);
   expect(metrics.clipped).toEqual([]);
   if(capture)await page.screenshot({path:out+'/'+file+'.jpg',quality:84,type:'jpeg'});
 }
 async function scene(){
   await expect(page.locator('.companion-canvas')).toHaveAttribute('data-scene-ready','true',{timeout:45000});
   await page.waitForFunction(()=>!Array.from(document.querySelectorAll('.scene-loader')).some(el=>Number(getComputedStyle(el).opacity)>0),null,{timeout:10000});
 }
 try {
   const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:45000});
   expect(response?.ok()).toBe(true);
   const asset=await page.locator('script[type=module]').first().getAttribute('src');
   say({status:response.status(),url:page.url(),asset,engine:browser.version(),viewport:options.viewport});
   await expect(b('Мені є 18')).toBeVisible({timeout:30000});
   await shot('01-age');
   await b('Мені є 18').tap();
   step='create character';
   await expect(page.getByRole('heading',{name:'Твій компаньйон'})).toBeVisible();
   await page.getByRole('textbox',{name:'Ім’я',exact:true}).fill('Міра');
   await scene();
   await shot('02-creator');
   await b('Обрати стиль').tap();
   await expect(b('Увійти до кімнати')).toBeVisible();
   if(capture)await shot('02b-style');
   await b('Увійти до кімнати').tap();
   const skip=b('Пропустити');
   if(await skip.isVisible()){
     if(capture){await scene();await shot('02c-tutorial');}
     await skip.tap();
   }
   step='room';
   await expect(page.getByRole('heading',{name:'Міра вдома'})).toBeVisible();
   await scene();
   await shot('03-room');
   step='chat';
   await b('Чат').tap();
   const input=page.getByRole('textbox',{name:'Повідомлення'});
   await input.tap();
   await expect(input).toBeFocused();
   await input.fill('Привіт! Мене звати Олена.');
   const geometry=await input.evaluate(el=>({inputBottom:el.getBoundingClientRect().bottom,visibleBottom:visualViewport.offsetTop+visualViewport.height,focused:document.activeElement===el}));
   say({inputGeometryWithoutPhysicalKeyboard:geometry});
   expect(geometry.inputBottom).toBeLessThanOrEqual(geometry.visibleBottom+2);
   await b('Надіслати').tap();
   await expect(page.locator('.message-row.assistant .bubble')).toContainText('Олена');
   await shot('04-chat');
   await b('Закрити').tap();
   for(const [title,action,file] of activities){
     step=title;
     await b('Разом').tap();
     await page.getByRole('button',{name:new RegExp(title)}).tap();
     await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();
     await b(action).tap();
     await expect(b('Поговорити')).toBeVisible();
     await shot(file);
     await b('Дім').tap();
   }
   step='settings';
   await b('Налаштування').tap();
   await expect(page.getByRole('heading',{name:'Налаштування'})).toBeVisible();
   await shot('10-settings');
   step='switch language';
   await page.getByLabel('Мова інтерфейсу').selectOption('pl');
   await expect(page.getByRole('heading',{name:'Ustawienia'})).toBeVisible();
   await expect(page.locator('html')).toHaveAttribute('lang','pl');
   await shot('11-language-pl');
   await page.getByLabel('Język interfejsu').selectOption('en');
   await expect(page.getByRole('heading',{name:'Settings',exact:true})).toBeVisible();
   await expect(page.locator('html')).toHaveAttribute('lang','en');
   await shot('12-language-en');
   await page.reload({waitUntil:'domcontentloaded'});
   await expect(b('Settings')).toBeVisible({timeout:30000});
   expect(errors).toEqual([]);
   endState='PASS';
 } catch(error) {
   endState='FAIL';
   say({error:error.message,errors,failed});
   if(capture)await page.screenshot({path:out+'/diagnostic-'+step.replaceAll(/[^a-zA-Z0-9-]+/g,'-')+'.jpg',type:'jpeg'}).catch(()=>{});
 } finally {
   say({result:endState,errors,failed});
   await context.close();
 }
 return endState==='PASS';
}
try {
 const result=await Promise.all(variants.map(run));
 if(result.some(x=>!x))process.exitCode=1;
} finally { await browser.close(); }
