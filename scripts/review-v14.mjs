import {chromium,webkit,devices,expect} from '@playwright/test'
import sharp from 'sharp'
import {mkdir,writeFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {join} from 'node:path'
import {skinTones,apparentAge,facePresets} from '../src/avatarCustomization.js'

const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/'
const out=process.env.REVIEW_OUT||'status/review/v14'
const server=process.env.REVIEW_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{stdio:'inherit'})
const safari=process.env.REVIEW_WEBKIT==='1'
const browser=safari?await webkit.launch({executablePath:process.env.WEBKIT_BIN||undefined}):await chromium.launch({
  executablePath:process.env.CHROMIUM_BIN||undefined,
  args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']
})
const profile={...devices['iPhone 13'],locale:'uk-UA',viewport:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:'block'}
const run=String(process.env.ONLY||'faces,body,skin,live').split(',')
const selection=gender=>({name:gender==='male'?'Марко':'Міра',gender,skin:'#bd8366',
  hair:gender==='male'?'crop':'bob',hairColor:gender==='male'?'#27201d':'#56311f',
  outfit:gender==='male'?'sweater':'home',clothes:gender==='male'?'#6c8477':'#bd7962'})
const meta={viewport:[390,844],browser:(safari?'Playwright WebKit':'Chromium')+' / iPhone 13 profile'}

async function newView(gender,options={}){
  const page=await browser.newPage(profile)
  const files=[],errors=[],bytes=new Map(),reads=[]
  page.on('request',req=>{
    const f=new URL(req.url()).pathname
    if(f.endsWith('.glb'))files.push(f.split('/').at(-1))
  })
  page.on('response',resp=>{
    const f=new URL(resp.url()).pathname
    if(f.endsWith('.glb')){
      if(!resp.ok())errors.push(resp.status()+' '+f)
      else reads.push(resp.body().then(b=>bytes.set(f.split('/').at(-1),b.length)).catch(e=>errors.push(String(e))))
    }
  })
  page.on('pageerror',e=>{errors.push(String(e));console.error(e)})
  page.on('console',m=>{if(/error|warning/.test(m.type())&&/THREE|shader|WebGL/i.test(m.text()))errors.push(m.text())})
  await page.addInitScript(({avatar,creator})=>{
    localStorage.setItem('tykho:age','true')
    localStorage.setItem('tykho:tutorialSeen','true')
    localStorage.setItem('tykho:preferences',JSON.stringify({language:'uk'}))
    if(!creator)localStorage.setItem('tykho:avatar',JSON.stringify(avatar))
  },{creator:options.creator,avatar:{...selection(gender),...options.avatar}})
  const canvas=page.locator('.companion-canvas[data-scene-ready=true] canvas')
  const button=name=>page.getByRole('button',{name,exact:true})
  const edit=async()=>{
    await button('Налаштування').click()
    await button('Змінити персонажа').click()
    await expect(canvas).toBeVisible({timeout:45000})
  }
  await page.goto(url+'?'+new URLSearchParams(options.params??{}))
  await expect(canvas).toBeVisible({timeout:45000})
  expect(errors).toEqual([])
  const finish=async()=>{
    await Promise.all(reads)
    expect(errors).toEqual([])
    await page.close()
    return {files,bytes:Object.fromEntries(bytes),errors}
  }
  return {page,canvas,button,edit,files,finish}
}
const label=(x,y,text,size=13,color='#f2e3ca',weight=500,anchor='start')=>
  `<text x="${x}" y="${y}" font-family="DejaVu Sans, sans-serif" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${text}</text>`
const backgrounds=title=>'<rect width="390" height="844" fill="#19231e"/>'+
  label(13,30,'ТИХО ВДОМА · ПЕРЕВІРКА V14',11,'#ddbe91',700)+
  label(13,60,title,23,'#f2e3ca',700)+'<path d="M12 74h366M12 811h366" stroke="#887359" opacity=".8"/>'
const framed=(x,y,w,h,caption)=>'<rect x="'+(x-1)+'" y="'+(y-1)+'" width="'+(w+2)+'" height="'+(h+28)+'" rx="3" fill="#29362c" stroke="#7b6c52" stroke-opacity=".75"/>'+
  label(x+w/2,y+h+18,caption,12,'#f2e3ca',600,'middle')
const compose=(file,svg,frames)=>sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="390" height="844">'+svg+'</svg>'))
  .composite(frames).jpeg({quality:94,mozjpeg:true}).toFile(join(out,file))
async function crop(page,kind,width,height){
  await page.waitForTimeout(180)
  if(kind==='face')await page.waitForFunction(()=>Number(document.querySelector('canvas')?.dataset.blink)<.05,null,{timeout:3500})
  const image=await page.locator('.companion-canvas').screenshot({type:'png',animations:'disabled',style:'.stage-label,.stage-home{visibility:hidden!important}'})
  const size=await sharp(image).metadata()
  const [x,y,w,h]=kind==='face'?[.22,.14,.56,.67]:kind==='waist'?[.33,.24,.34,.66]:[.339,.012,.322,.98]
  const cut={left:Math.round(size.width*x),top:Math.round(size.height*y),
    width:Math.round(size.width*w),height:Math.round(size.height*h)}
  return sharp(image).extract(cut).resize(width,height,{fit:'contain',background:'#29362c'}).toBuffer()
}
async function faceSheet(gender){
  const {page,button,canvas,edit,files,finish}=await newView(gender,{params:{custom:'sheet'}})
  expect(files).not.toContain('customization-v14.glb')
  await edit()
  await button('02 · Обличчя').click()
  await expect(canvas).toHaveAttribute('data-custom-face','active',{timeout:35000})
  const frames=[],presets=[]
  let svg=backgrounds(gender==='male'?'П’ять облич · чоловік':'П’ять облич · жінка')
  for(const [i,preset] of facePresets(gender).entries()){
    const btn=page.locator('.face-presets button').nth(i)
    await btn.click()
    await expect(btn).toHaveAttribute('aria-pressed','true')
    await expect(page.getByRole('slider',{name:'Вік',exact:true})).toHaveValue(String(apparentAge(preset)))
    const [x,y]=[[12,90],[200,90],[12,329],[200,329],[106,567]][i]
    const input=await crop(page,'face',178,202)
    frames.push({input,left:x,top:y})
    svg+=framed(x,y,178,202,`${i+1}  ·  ${apparentAge(preset)} р.`)
    presets.push({preset:i+1,age:apparentAge(preset),keys:preset})
  }
  svg+=label(195,831,'ОДНАКОВЕ СВІТЛО  /  390 × 844',10,'#c7af91',500,'middle')
  const file='faces-'+(gender==='male'?'man':'woman')+'.jpg'
  await compose(file,svg,frames)
  const load=await finish()
  expect(load.files.filter(f=>f==='customization-v14.glb')).toHaveLength(1)
  return {file,presets,load}
}
async function skinSheet(){
  const {page,button,edit,canvas,files,finish}=await newView('female',{params:{custom:'sheet'}})
  await edit()
  await button('Великий план обличчя').click()
  await expect(page.locator('[data-portrait-light=room]')).toBeVisible()
  const frames=[],names=['Дуже світла','Світла','Золотиста','Тепла','Мідна','Темна']
  let svg=backgrounds('Шість відтінків шкіри')
  for(const [i,color] of skinTones.entries()){
    await button('Колір шкіри: '+names[i]).click()
    await expect(canvas).toHaveAttribute('data-skin-tone',color)
    const x=i%2?200:12,y=90+239*Math.floor(i/2)
    frames.push({input:await crop(page,'face',178,202),left:x,top:y})
    svg+=framed(x,y,178,202,names[i])
  }
  svg+=label(195,831,'ТА САМА МОДЕЛЬ І ОСВІТЛЕННЯ',10,'#c7af91',500,'middle')
  await compose('skin-tones.jpg',svg,frames)
  expect(files).not.toContain('customization-v14.glb')
  return finish()
}
async function bodyReview(){
  const {page,button,edit,canvas,files,finish}=await newView('female',{params:{custom:'physique'}})
  await edit()
  const frames=[]
  let svg=backgrounds('Три статури')
  for(const [i,[name,id]] of [['Худа','lean'],['Середня','standard'],['Повніша','full']].entries()){
    await button(name).click()
    await expect(canvas).toHaveAttribute('data-physique',id)
    const x=12+124*i
    frames.push({input:await crop(page,'body',118,343),left:x,top:102},
      {input:await crop(page,'waist',118,224),left:x,top:519})
    svg+=framed(x,102,118,343,name)+framed(x,519,118,224,'Силует')
  }
  svg+=label(195,831,'175 СМ  /  ОДНАКОВИЙ ОДЯГ',10,'#c7af91',500,'middle')
  await compose('physiques.jpg',svg,frames)
  expect(files).not.toContain('customization-v14.glb')
  const result=await finish()
  const close=await newView('male',{params:{custom:'clothes'},avatar:{physique:'full'}})
  await close.edit()
  await expect(close.canvas).toHaveAttribute('data-physique','full')
  await close.button('Обрати стиль').click()
  await close.page.waitForTimeout(450)
  await close.page.screenshot({path:join(out,'fuller-outfit.jpg'),type:'jpeg',quality:94,animations:'disabled'})
  return {body:result,close:await close.finish()}
}
async function live(){
  const {page,button,edit,canvas,files,finish}=await newView('male')
  expect(files).not.toContain('customization-v14.glb')
  await edit()
  await button('Повніша').click()
  const height=page.getByRole('slider',{name:'Зріст',exact:true})
  await height.fill('184')
  await expect(canvas).toHaveAttribute('data-avatar-height','184')
  await button('02 · Обличчя').click()
  await expect(canvas).toHaveAttribute('data-custom-face','active',{timeout:25000})
  const last=page.locator('.face-presets button').nth(4)
  await last.click()
  for(const [name,value] of [['Вік','43'],['Форма очей','18'],['Ніс','-52'],['Губи','35'],['Щелепа','51'],['Брови','-30']]){
    const slider=page.getByRole('slider',{name,exact:true})
    await slider.fill(value)
    await expect(slider).toHaveValue(value)
  }
  await expect(last).toHaveAttribute('aria-pressed','false')
  await button('Обрати стиль').click()
  await button('Увійти до кімнати').click()
  await expect(canvas).toBeVisible({timeout:45000})
  await expect(canvas).toHaveAttribute('data-avatar-height','184',{timeout:20000})
  await expect(canvas).toHaveAttribute('data-physique','full')
  await expect(canvas).toHaveAttribute('data-custom-face','active',{timeout:25000})
  const persisted=await page.evaluate(()=>JSON.parse(localStorage.getItem('tykho:avatar')))
  expect(persisted.height).toBe(184)
  expect(persisted.face).toEqual({eyeShape:.18,nose:-.52,lips:.35,jaw:.51,brows:-.30,age:.8})
  await page.waitForFunction(()=>Number(document.querySelector('canvas')?.dataset.blink)>=.85,null,{timeout:15000})
  await button('Чат').click()
  await page.getByRole('textbox',{name:'Повідомлення'}).fill('Я отримав чудову новину, мене підвищили!')
  await button('Надіслати').click()
  await expect(canvas).toHaveAttribute('data-life-emotion',/^joy:0\.9/,{timeout:25000})
  await expect(canvas).toHaveAttribute('data-custom-face','active',{timeout:25000})
  await button('Закрити').click()
  await button('Разом').click()
  await page.getByRole('button',{name:/Вечір кіно/}).click()
  await expect(canvas).toHaveAttribute('data-journey','sit',{timeout:65000})
  await expect(canvas).toHaveAttribute('data-activity-motion','movie',{timeout:40000})
  const load=await finish()
  expect(load.bytes['customization-v14.glb']).toBeLessThan(300_000)
  return {persisted,load}
}
try{
  await mkdir(out,{recursive:true})
  for(let i=0;i<80;i++){
    try{if((await fetch(url)).ok)break}catch{}
    await new Promise(r=>setTimeout(r,150))
  }
  if(run.includes('faces'))meta.faceSheets=await Promise.all(['female','male'].map(faceSheet))
  if(run.includes('body'))meta.physiques=await bodyReview()
  if(run.includes('skin'))meta.skin=await skinSheet()
  if(run.includes('live'))meta.live=await live()
  await writeFile(join(out,'audit-'+run.join('-')+'.json'),JSON.stringify(meta,null,2)+'\n')
}finally{
  await browser.close()
  server?.kill()
}
