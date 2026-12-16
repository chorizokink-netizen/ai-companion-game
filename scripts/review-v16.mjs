import {chromium,webkit,devices,expect} from '@playwright/test'
import sharp from 'sharp'
import {mkdir,writeFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {join} from 'node:path'
import {decorChoices,roomStyles} from '../src/roomDesign.js'
import {apparentAge,facePresets} from '../src/avatarCustomization.js'

const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/'
const out=process.env.REVIEW_OUT||'status/review/v16'
const server=process.env.REVIEW_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{stdio:'inherit'})
const safari=process.env.REVIEW_WEBKIT==='1'
const browser=safari?await webkit.launch({executablePath:process.env.WEBKIT_BIN||undefined}):await chromium.launch({
  executablePath:process.env.CHROMIUM_BIN||undefined,
  args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']
})
const profile={...devices['iPhone 13'],locale:'uk-UA',viewport:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:'block'}
const run=String(process.env.ONLY||'faces,beard,rooms,live').split(',')
const selection=gender=>({name:gender==='male'?'Марко':'Міра',gender,skin:'#bd8366',
  hair:gender==='male'?'crop':'tied',hairColor:gender==='male'?'#27201d':'#56311f',
  outfit:'formal',clothes:'#6c8477',beard:'stubble'})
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
  const roomView=page.locator('.companion-canvas[data-scene-ready=true]')
  const canvas=roomView.locator('canvas')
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
  return {page,canvas,roomView,button,edit,files,finish}
}
const label=(x,y,text,size=13,color='#f2e3ca',weight=500,anchor='start')=>
  `<text x="${x}" y="${y}" font-family="DejaVu Sans, sans-serif" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${text}</text>`
const backgrounds=title=>'<rect width="390" height="844" fill="#19231e"/>'+
  label(13,30,'ТИХО ВДОМА · ПЕРЕВІРКА V16',11,'#ddbe91',700)+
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
    face:[.225,.125,.55,.72],beard:[.17,.265,.66,.72],body:[.309,.009,.382,.982],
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
const optional=files=>files.filter(f=>roomStyles.some(s=>f===s.id+'.glb')||decorChoices.some(d=>f===d.id+'.glb'))
const intro=async data=>{
  expect(optional(data.files)).toEqual([])
  await data.button('Оформити кімнату').click()
  expect(optional(data.files)).toEqual([])
}
const selectedStyle=async(id,{roomView,button})=>{
  const style=roomStyles.find(o=>o.id===id)
  await button(style.name).click()
  await expect(roomView).toHaveAttribute('data-room-style',id,{timeout:35000})
  await expect(roomView).toHaveAttribute('data-room-assets','ready',{timeout:35000})
}
const screenshot=async(data,file)=>{
  await data.page.waitForTimeout(380)
  await data.page.screenshot({path:join(out,file),type:'jpeg',quality:94,animations:'disabled',timeout:45000})
}

async function beardReview(){
  const view=await newView('male',{params:{custom:'sheet',phase:0}})
  const {page,button,edit,canvas,finish}=view
  await edit()
  await button('02 · Обличчя').click()
  await expect(canvas).toHaveAttribute('data-beard','stubble',{timeout:35000})
  const states=[]
  for(const [id,title,file] of [
    ['stubble','Легка щетина','stubble-close.jpg'],
    ['shaved','Чисто виголений','clean-shaven.jpg']
  ]){
    await button(title).click()
    await expect(canvas).toHaveAttribute('data-beard',id)
    const photo=await crop(page,'beard',350,540)
    const art=backgrounds(title)+framed(20,107,350,540,'Одна модель · одна камера')+
      label(195,831,'ПОРІВНЯННЯ  /  390 × 844',10,'#c7af91',500,'middle')
    await compose(file,art,[{input:photo,left:20,top:107}])
    states.push({id,file})
  }
  return {states,load:await finish()}
}

async function viewRoomCrop(data,w,h,view){
  await data.page.waitForTimeout(380)
  const image=await data.roomView.screenshot({type:'png',animations:'disabled',style:'.stage-home,.stage-label{visibility:hidden!important}'})
  const m=await sharp(image).metadata()
  const cut={left:0,top:Math.round(m.height*(view==='living'?.16:.17)),width:m.width,height:Math.round(m.height*(view==='living'?.76:.68))}
  return sharp(image).extract(cut).resize(w,h,{fit:'cover',position:'centre'}).toBuffer()
}

async function roomReview(){
  const shots=[]
  for(const style of roomStyles){
    const data=await newView('female',{params:{custom:'gallery'}})
    await intro(data)
    await selectedStyle(style.id,data)
    await data.button('Закрити').click()
    const file='room-'+style.id+'.jpg'
    const living=await viewRoomCrop(data,358,411,'living')
    await data.button('Оформити кімнату').click()
    await data.button('Зона біля вікна').click()
    await data.button('Закрити').click()
    const window=await viewRoomCrop(data,358,235,'window')
    const art=backgrounds(style.name)+framed(16,91,358,411,'Вітальня')+framed(16,552,358,235,'Зона біля вікна')+
      label(195,836,'ОДИН СТИЛЬ · ДВА РАКУРСИ  /  390 × 844',9,'#c7af91',500,'middle')
    await compose(file,art,[{input:living,left:16,top:91},{input:window,left:16,top:552}])
    const load=await data.finish()
    expect(optional(load.files)).toEqual([style.id+'.glb'])
    shots.push({file,load})
  }
  const data=await newView('female',{params:{custom:'decor'}})
  await intro(data)
  await selectedStyle('plants',data)
  for(const item of decorChoices)await data.button(item.name).click()
  await expect(data.roomView).toHaveAttribute('data-room-decor',decorChoices.map(o=>o.id).join(','),{timeout:35000})
  await expect(data.roomView).toHaveAttribute('data-room-assets','ready')
  await data.button('Закрити').click()
  await screenshot(data,'room-all-decor.jpg')
  const load=await data.finish()
  expect(optional(load.files).slice().sort()).toEqual(['plants.glb',...decorChoices.map(o=>o.id+'.glb')].sort())
  return {styles:shots,decor:{file:'room-all-decor.jpg',load}}
}

async function live(){
  const data=await newView('female')
  const {page,button,canvas,roomView,finish}=data
  await intro(data)
  await selectedStyle('scandinavian',data)
  await selectedStyle('modern',data)
  await button('Рослина').click()
  await expect(roomView).toHaveAttribute('data-room-decor','plant',{timeout:35000})
  await button('Рослина').click()
  await expect(roomView).toHaveAttribute('data-room-decor','')
  await button('Картина').click()
  await expect(roomView).toHaveAttribute('data-room-decor','art',{timeout:35000})
  await button('Закрити').click()
  await page.reload()
  await expect(roomView).toHaveAttribute('data-room-style','modern',{timeout:45000})
  await expect(roomView).toHaveAttribute('data-room-decor','art',{timeout:35000})
  await button('Оформити кімнату').click()
  await button('Початковий вигляд').click()
  await expect(roomView).toHaveAttribute('data-room-style','base')
  await expect(roomView).toHaveAttribute('data-room-decor','art')
  await button('Закрити').click()
  const persisted=await page.evaluate(()=>JSON.parse(localStorage.getItem('tykho:roomDesign')))
  expect(persisted).toEqual({style:null,decor:['art']})
  await button('Разом').click()
  await page.getByRole('button',{name:/Вечір кіно/}).click()
  await expect(canvas).toHaveAttribute('data-journey','sit',{timeout:65000})
  await expect(canvas).toHaveAttribute('data-activity-motion','movie',{timeout:40000})
  const load=await finish()
  expect(optional(load.files)).not.toContain('plants.glb')
  expect(optional(load.files)).not.toContain('lamp.glb')
  return {persisted,load}
}
try{
  await mkdir(out,{recursive:true})
  for(let i=0;i<80;i++){
    try{if((await fetch(url)).ok)break}catch{}
    await new Promise(r=>setTimeout(r,150))
  }
  if(run.includes('faces'))meta.faceSheet=await faceSheet('female')
  if(run.includes('beard'))meta.beard=await beardReview()
  if(run.includes('rooms'))meta.roomDesign=await roomReview()
  if(run.includes('live'))meta.live=await live()
  await writeFile(join(out,'audit-'+run.join('-')+'.json'),JSON.stringify(meta,null,2)+'\n')
}finally{
  await browser.close()
  server?.kill()
}
