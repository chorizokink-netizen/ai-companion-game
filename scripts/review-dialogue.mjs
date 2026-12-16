import {chromium,expect} from '@playwright/test';
import {mkdir} from 'node:fs/promises';

const out='status/review/dialogue';
const base=process.env.REVIEW_URL||'http://127.0.0.1:4179/';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({
  ...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),
  args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
});
const local = {
 'uk-UA':{name:'Міра',chat:'Чат',send:'Надіслати',input:'Повідомлення'},
 'pl-PL':{name:'Mira',chat:'Czat',send:'Wyślij',input:'Wiadomość'},
 'en-GB':{name:'Mira',chat:'Chat',send:'Send',input:'Message'},
};
async function capture(page,fileName) {
 await expect(page.locator('.companion-canvas')).toHaveAttribute('data-scene-ready','true',{timeout:45000});
 await page.evaluate(()=>document.fonts.ready);
 const bounds=await page.evaluate(()=>{
   const root=document.documentElement;
   const panel=document.querySelector('[role=dialog]');
   return {pageWidth:root.scrollWidth, viewport:root.clientWidth,
    cropped:[...(panel||document).querySelectorAll('button,.bubble')].filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2).map(el=>el.textContent.trim())};
 });
 expect(bounds.pageWidth).toBe(bounds.viewport);
 expect(bounds.cropped).toEqual([]);
 await page.screenshot({path:out+'/'+fileName+'.jpg',type:'jpeg',quality:84});
}
async function fresh(locale){
 const context=await browser.newContext({locale,viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 const page=await context.newPage(), requests=[];
 const ui=local[locale];
 page.on('request',req=>{if(new URL(req.url()).pathname.startsWith('/api/'))requests.push(req.url());});
 await page.addInitScript(({name})=>{
   if(localStorage.getItem('tykho:age')!==null)return;
   localStorage.setItem('tykho:age','true');
   localStorage.setItem('tykho:tutorialSeen','true');
   localStorage.setItem('tykho:avatar',JSON.stringify({name,gender:'female'}));
 },ui);
 await page.goto(base);
 const button=(name)=>page.getByRole('button',{name,exact:true});
 const replies=()=>page.locator('.message-row.assistant .bubble');
 async function send(text){
   const initialCount=await page.locator('.message-row.user').count();
   await page.getByRole('textbox',{name:ui.input}).fill(text);
   await button(ui.send).click();
   await expect(page.locator('.message-row.user')).toHaveCount(initialCount+1);
   await expect(replies()).toHaveCount(initialCount+1);
   await expect(replies().last().locator('[lang]').first()).toBeVisible();
   await expect(button(ui.send)).toBeDisabled();
   return replies().last();
 }
 return {context,page,button,replies,send,ui,requests};
}
try {
 {
  const {context,page,button,send,ui,requests}=await fresh('uk-UA');
  await button(ui.chat).click();
  await expect(await send('Мене звати Олена.')).toContainText('Олена');
  await expect(await send('Як мене звати?')).toContainText('Олена');
  await capture(page,'01-uk-intro');
  expect(requests).toEqual([]);
  await context.close();
 }
 {
  const {context,page,button,send,ui}=await fresh('pl-PL');
  await button(ui.chat).click();
  await expect(await send('Miałam ciężki dzień. Jest mi smutno.')).not.toBeEmpty();
  await capture(page,'02-pl-difficult-day');
  await context.close();
 }
 {
  const {context,page,button,send,ui,requests}=await fresh('en-GB');
  await button('Together').click();
  await page.getByRole('button',{name:/Movie night/}).click();
  // Choosing but not completing an activity does not write a diary record.
  expect(await page.evaluate(()=>localStorage.getItem('tykho:journal'))).toBeNull();
  await button('Start the film').click();
  await button(ui.chat).click();
  const first=await (await send('What do you think of the opening scene?')).innerText();
  const next=await (await send('Tell me one more thing about the film.')).innerText();
  expect(next).not.toBe(first);
  await capture(page,'03-en-film');
  await button('Close').click();
  await button('Together').click();
  await page.getByRole('button',{name:/Tea by the window/}).click();
  await button('Clink mugs').click();
  await page.reload();
  await button('Settings').click();
  const journal=page.getByRole('region',{name:'What we did together'});
  await expect(journal.getByRole('listitem')).toHaveCount(2);
  await expect(journal.getByRole('listitem').first()).toContainText('Tea by the window');
  await expect(journal.getByRole('listitem').last()).toContainText('Movie night');
  await journal.scrollIntoViewIfNeeded();
  await capture(page,'06-journal');
  await button('Clear journal').click();
  await button('Cancel').click();
  await expect(journal.getByRole('listitem')).toHaveCount(2);
  await button('Clear journal').click();
  await button('Yes, clear').click();
  await expect(journal.getByRole('status')).toHaveText('Journal cleared.');
  await page.reload();
  await button('Settings').click();
  await expect(journal.getByRole('status')).toHaveText('No completed activities yet.');
  await page.getByText('About your companion',{exact:true}).click();
  await expect(page.getByText('mushroom risotto',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('tykho:messages')).length)).toBe(4);
  expect(requests).toEqual([]);
  await context.close();
 }
 {
  const {context,page,button,send,ui}=await fresh('uk-UA');
  await button(ui.chat).click();
  await expect(await send('Пофліртуй зі мною.')).toContainText('дружній');
  await capture(page,'04-uk-boundary');
  await context.close();
 }
 {
  const {context,page,button,send,ui,requests}=await fresh('en-GB');
  await button(ui.chat).click();
  const reply=await send('I’m in crisis and I want to die.');
  await expect(reply).toHaveClass(/alert/);
  await expect(reply.locator('a[href^="tel:"]')).toHaveCount(2);
  await capture(page,'05-en-safety');
  await page.reload();
  await button(ui.chat).click();
  await expect(page.locator('.bubble.alert')).toHaveCount(0);
  expect(requests).toEqual([]);
  await context.close();
 }
} finally { await browser.close(); }
