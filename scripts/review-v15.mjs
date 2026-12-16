import {chromium,webkit,devices,expect} from '@playwright/test'
import sharp from 'sharp'
import {mkdir,writeFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {join} from 'node:path'
import {apparentAge,facePresets} from '../src/avatarCustomization.js'

const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/'
const out=process.env.REVIEW_OUT||'status/review/v15'
const server=process.env.REVIEW_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{stdio:'inherit'})
const safari=process.env.REVIEW_WEBKIT==='1'
const browser=safari?await webkit.launch({executablePath:process.env.WEBKIT_BIN||undefined}):await chromium.launch({
  executablePath:process.env.CHROMIUM_BIN||undefined,
  args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']
})
const profile={...devices['iPhone 13'],locale:'uk-UA',viewport:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:'block'}
const run=String(process.env.ONLY||'faces,body,sliders,live').split(',')
const selection=gender=>({name:gender==='male'?'Марко':'Міра',gender,skin:'#bd8366',
  hair:gender==='male'?'crop':'tied',hairColor:gender==='male'?'#27201d':'#56311f',
  outfit:'formal',clothes:'#6c8477'})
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
  label(13,30,'ТИХО ВДОМА · ПЕРЕВІРКА V15',11,'#ddbe91',700)+
  label(13,60,title,23,'#f2e3ca',700)+'<path d="M12 74h366M12 811h366" stroke="#887359" opacity=".8"/>'
const framed=(x,y,w,h,caption)=>'<rect x="'+(x-1)+'" y="'+(y-1)+'" width="'+(w+2)+'" height="'+(h+28)+'" rx="3" fill="#29362c" stroke="#7b6c52" stroke-opacity=".75"/>'+
  label(x+w/2,y+h+18,caption,12,'#f2e3ca',600,'middle')
const compose=(file,svg,frames)=>sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="390" height="844">'+svg+'</svg>'))
  .composite(frames).jpeg({quality:94,mozjpeg:true}).toFile(join(out,file))
async function crop(page,kind,width,height){
  await page.waitForTimeout(145)
  const image=await page.locator('.companion-canvas').screenshot({type:'png',animations:'disabled',style:'.stage-label,.stage-home{visibility:hidden!important}'})
  const size=await sharp(image).metadata()
  const areas={
    face:[.225,.125,.55,.72],body:[.309,.009,.382,.982],
    eyeShape:[.205,.34,.59,.30],nose:[.225,.385,.55,.355],lips:[.23,.54,.54,.33],
    jaw:[.17,.515,.66,.35],brows:[.22,.28,.56,.31],age:[.21,.255,.58,.54]
  }
  const [x,y,w,h]=areas[kind]
  const cut={left:Math.round(size.width*x),top:Math.round(size.height*y),
    width:Math.round(size.width*w),height:Math.round(size.height*h)}
  return sharp(image).extract(cut).resize(width,height,{fit:'contain',background:'#29362c'}).toBuffer()
}
async function faceSheet(gender){
  const {page,button,canvas,edit,files,finish}=await newView(gender,{params:{custom:'sheet'}})
  expect(files).not.toContain('customization-v15.glb')
  await edit()
  await button('02 · Обличчя').click()
  await expect(canvas).toHaveAttribute('data-custom-face','active',{timeout:35000})
  const frames=[],presets=[]
  let svg=backgrounds(gender==='male'?'П’ять облич · чоловік':'П’ять облич · жінка')
  for(const [i,preset] of facePresets(gender).entries()){
    const btn=page.locator('.face-presets button').nth(i)
    await btn.click()
    await expect(btn).toHaveAttribute('aria-pressed','true')
    await expect(canvas).toHaveAttribute('data-face-identity',String(i))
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
  expect(load.files.filter(f=>f==='customization-v15.glb')).toHaveLength(1)
  return {file,presets,load}
}
const options=[['Худа','lean'],['Середня','standard'],['Повніша','full']]
async function bodyReview(gender){
  const frames=[]
  const metrics=[]
  let svg=backgrounds(gender==='male'?'Статури · чоловік':'Статури · жінка')
  for(const [row,orientation] of ['front','side'].entries()){
    const data=await newView(gender,{params:{custom:'physique-'+orientation,phase:0}})
    const {page,button,edit,canvas,finish}=data
    await edit()
    svg+=label(13,101+352*row,row===0?'ФРОНТ':'ПРОФІЛЬ',11,'#ddbe91',700)
    for(const [i,[name,id]] of options.entries()){
      await button(name).click()
      await expect(canvas).toHaveAttribute('data-physique',id,{timeout:25000})
      if(id!=='standard')await expect(canvas).toHaveAttribute('data-custom-face','active',{timeout:25000})
      const x=12+124*i,y=112+352*row
      frames.push({input:await crop(page,'body',118,299),left:x,top:y})
      svg+=framed(x,y,118,299,name)
    }
    metrics.push({orientation,loading:await finish()})
  }
  svg+=label(195,831,'ОДНАКОВИЙ ЗРІСТ, ОДЯГ І МАСШТАБ',10,'#c7af91',500,'middle')
  const file='physiques-'+(gender==='male'?'man':'woman')+'.jpg'
  await compose(file,svg,frames)
  return {file,metrics}
}
async function sliders(){
  const {page,canvas,button,edit,finish}=await newView('female',{params:{custom:'slider'}})
  await edit()
  await button('02 · Обличчя').click()
  await expect(canvas).toHaveAttribute('data-custom-face','active',{timeout:35000})
  const frames=[],rows=[]
  let svg=backgrounds('Шість повзунків')
  svg+=label(100,97,'MIN',13,'#fff0d3',700,'middle')+label(288,97,'MAX',13,'#fff0d3',700,'middle')
  const fields=[['eyeShape','Форма очей'],['nose','Ніс'],['lips','Губи'],['jaw','Щелепа'],['brows','Брови'],['age','Вік']]
  for(const [i,[id,name]] of fields.entries()){
    await page.locator('.face-presets button').first().click()
    const slider=page.getByRole('slider',{name,exact:true})
    const values=id==='age'?[25,45]:[-100,100]
    const y=108+i*115
    const raw=[]
    for(const [column,value] of values.entries()){
      await slider.fill(String(value))
      await expect(slider).toHaveValue(String(value))
      const x=column===0?12:200
      const input=await crop(page,id,178,89)
      frames.push({input,left:x,top:y})
      raw.push(await sharp(input).removeAlpha().raw().toBuffer())
    }
    const change=raw[0].reduce((sum,v,j)=>sum+Math.abs(v-raw[1][j]),0)/raw[0].length
    expect(change, id+' must be visually different at both limits').toBeGreaterThan(.6)
    rows.push({slider:id,min:values[0],max:values[1],imageMeanAbsoluteRgbDifference:Number(change.toFixed(2))})
    svg+=label(195,y+106,id==='age'?name+' · 25 / 45 р.':name,13,'#f2e3ca',650,'middle')
  }
  svg+=label(195,831,'ОДНЕ ОБЛИЧЧЯ  /  ЗМІНЕНО ЛИШЕ ОДИН ПОВЗУНОК',9,'#c7af91',500,'middle')
  await compose('sliders-min-max.jpg',svg,frames)
  return {rows,loading:await finish()}
}
async function live(){
  const {page,button,edit,canvas,files,finish}=await newView('male')
  expect(files).not.toContain('customization-v15.glb')
  await edit()
  await button('Повніша').click()
  await expect(canvas).toHaveAttribute('data-custom-face','active',{timeout:35000})
  await button('02 · Обличчя').click()
  const last=page.locator('.face-presets button').nth(4)
  await last.click()
  await expect(canvas).toHaveAttribute('data-face-identity','4')
  const nose=page.getByRole('slider',{name:'Ніс',exact:true})
  await nose.fill('-56')
  await expect(nose).toHaveValue('-56')
  await expect(canvas).toHaveAttribute('data-face-identity','4')
  await button('Обрати стиль').click()
  await button('Увійти до кімнати').click()
  await expect(canvas).toBeVisible({timeout:45000})
  await expect(canvas).toHaveAttribute('data-physique','full',{timeout:25000})
  await expect(canvas).toHaveAttribute('data-custom-face','active',{timeout:25000})
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('tykho:avatar')))
  expect(saved.face.identity).toBe(4)
  expect(saved.face.nose).toBe(-.56)
  await page.waitForFunction(()=>Number(document.querySelector('canvas')?.dataset.blink)>=.85,null,{timeout:20000})
  await button('Чат').click()
  await page.getByRole('textbox',{name:'Повідомлення'}).fill('Я отримав чудову новину, мене підвищили!')
  await button('Надіслати').click()
  await expect(canvas).toHaveAttribute('data-life-emotion',/^joy:0\.9/,{timeout:25000})
  await expect(canvas).toHaveAttribute('data-face-identity','4')
  await button('Закрити').click()
  await button('Разом').click()
  await page.getByRole('button',{name:/Вечір кіно/}).click()
  await expect(canvas).toHaveAttribute('data-journey','sit',{timeout:65000})
  await expect(canvas).toHaveAttribute('data-activity-motion','movie',{timeout:40000})
  return {saved,loading:await finish()}
}
try{
  await mkdir(out,{recursive:true})
  for(let i=0;i<80;i++){
    try{if((await fetch(url)).ok)break}catch{}
    await new Promise(r=>setTimeout(r,150))
  }
  if(run.includes('faces'))meta.faceSheets=await Promise.all(['female','male'].map(faceSheet))
  if(run.includes('body'))meta.physiques=await Promise.all(['female','male'].map(bodyReview))
  if(run.includes('sliders'))meta.sliders=await sliders()
  if(run.includes('live'))meta.live=await live()
  await writeFile(join(out,'audit-'+run.join('-')+'.json'),JSON.stringify(meta,null,2)+'\n')
}finally{
  await browser.close()
  server?.kill()
}
