import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const out='status/review/i18n';
const base=process.env.REVIEW_URL||'http://127.0.0.1:4178/';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({
  ...(process.env.CHROMIUM ? {executablePath:process.env.CHROMIUM}:{}),
  args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
});
const local = {
 'uk-UA':{lang:'uk',age:'Мені є 18',style:'Обрати стиль',room:'Увійти до кімнати',settings:'Налаштування',together:'Разом',tea:'Чай біля вікна'},
 'pl-PL':{lang:'pl',age:'Mam co najmniej 18 lat',style:'Wybierz styl',room:'Wejdź do pokoju',settings:'Ustawienia',together:'Razem',tea:'Herbata przy oknie'},
 'en-GB':{lang:'en',age:'I’m 18 or older',style:'Choose a style',room:'Enter the room',settings:'Settings',together:'Together',tea:'Tea by the window'},
};
async function capture(page,name) {
 await expect(page.locator('.companion-canvas')).toHaveAttribute('data-scene-ready','true',{timeout:45000});
 await page.evaluate(()=>document.fonts.ready);
 const bounds=await page.evaluate(()=>{
   const root=document.documentElement;
   const panel=document.querySelector('[role=dialog]');
   const btns=[...(panel||document).querySelectorAll('button')];
   return {pageWidth:root.scrollWidth, viewport:root.clientWidth, overflow:btns.filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2).map(el=>el.textContent.trim())};
 });
 expect(bounds.pageWidth).toBe(bounds.viewport);
 expect(bounds.overflow).toEqual([]);
 await page.screenshot({path:out+'/'+name+'.jpg',type:'jpeg',quality:84});
}
async function fresh(locale,viewport={width:390,height:844}) {
 const context=await browser.newContext({locale,viewport,isMobile:true,hasTouch:true,deviceScaleFactor:1});
 const page=await context.newPage();
 page.on('pageerror',error=>console.error(locale,error));
 await page.goto(base);
 const word=local[locale], b=(name)=>page.getByRole('button',{name,exact:true});
 await expect(page.locator('html')).toHaveAttribute('lang',word.lang);
 await b(word.age).click();
 await b(word.style).click();
 await b(word.room).click();
 return {context,page,b,word};
}
try {
 for(const locale of Object.keys(local)){
  const {context,page,b,word}=await fresh(locale);
  const tutorial=page.getByRole('dialog');
  if(locale==='uk-UA'){
   for(const [index,title] of ['Поговори з компаньйоном','Обери заняття','Керуй пам’яттю'].entries()){
    await expect(tutorial.getByRole('heading',{name:title})).toBeFocused();
    await capture(page,'0'+(index+6)+'-tutorial-'+(index+1));
    await b(index===2?'Готово':'Далі').click();
   }
  } else await b(locale==='pl-PL'?'Pomiń':'Skip').click();
  await expect(tutorial).toHaveCount(0);
  await b(word.together).focus();
  await page.keyboard.press('Enter');
  await expect(tutorial.getByRole('button',{name:new RegExp(word.tea)})).toBeVisible();
  await capture(page,'0'+(Object.keys(local).indexOf(locale)+1)+'-'+word.lang);
  await page.keyboard.press('Escape');
  await expect(b(word.together)).toBeFocused();
  if(locale==='en-GB'){
   await b(word.settings).click();
   await expect(page.getByRole('dialog').getByRole('heading',{name:word.settings,exact:true})).toBeFocused();
   await page.getByLabel('Text size').selectOption('large');
   await expect(page.locator('html')).toHaveAttribute('data-text-size','large');
   await page.getByLabel('Text size').selectOption('largest');
   await capture(page,'04-largest-text');
   await page.getByLabel('High contrast').check();
   await expect(page.locator('html')).toHaveAttribute('data-contrast','true');
   await capture(page,'05-high-contrast');
   await page.getByLabel('Display language').selectOption('pl');
   await expect(page.locator('html')).toHaveAttribute('lang','pl');
   await page.getByLabel('Kraj pomocy kryzysowej').selectOption('UA');
   await page.reload();
   await expect(page.locator('html')).toHaveAttribute('lang','pl');
   await expect(page.locator('html')).toHaveAttribute('data-text-size','largest');
   await expect(page.locator('html')).toHaveAttribute('data-contrast','true');
   await expect(page.getByRole('dialog')).toHaveCount(0);
   await page.getByRole('button',{name:'Czat',exact:true}).click();
   await page.getByRole('textbox',{name:'Wiadomość'}).fill('Jestem w kryzysie');
   await page.getByRole('button',{name:'Wyślij',exact:true}).click();
   for(const number of ['112','7333'])await expect(page.locator('a[href="tel:'+number+'"]')).toBeVisible();
   await expect(page.locator('a[href="tel:116123"]')).toHaveCount(0);
   await page.reload();
   await page.getByRole('button',{name:'Czat',exact:true}).click();
   await expect(page.locator('.bubble.alert')).toHaveCount(0);
   await page.keyboard.press('Escape');
   await page.getByRole('button',{name:'Ustawienia',exact:true}).click();
   await page.evaluate(async()=>{await navigator.serviceWorker.ready});
   await page.getByRole('link',{name:'Polityka prywatności'}).click();
   await expect(page.getByRole('heading',{name:/Політика конфіденційності/}).first()).toBeVisible();
  }
  await context.close();
 }
 // Narrow viewport plus largest text, a separate functional boundary check.
 const {page,b,context}=await fresh('en-GB',{width:320,height:640});
 await b('Skip').click();
 await b('Settings').click();
 await page.getByLabel('Text size').selectOption('largest');
 const width=await page.evaluate(()=>document.documentElement.scrollWidth);
 expect(width).toBe(320);
 await context.close();
} finally { await browser.close(); }
