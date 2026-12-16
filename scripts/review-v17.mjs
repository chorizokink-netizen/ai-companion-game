import {chromium,webkit,devices,expect} from '@playwright/test'
import sharp from 'sharp'
import {mkdir,writeFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {join} from 'node:path'
import {decorChoices,roomStyles} from '../src/roomDesign.js'
import {apparentAge,facePresets} from '../src/avatarCustomization.js'

const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/'
const out=process.env.REVIEW_OUT||'status/review/v17'
const referenceUrl=process.env.REFERENCE_URL
const server=process.env.REVIEW_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{stdio:'inherit'})
const safari=process.env.REVIEW_WEBKIT==='1'
const browser=safari?await webkit.launch({executablePath:process.env.WEBKIT_BIN||undefined}):await chromium.launch({
  executablePath:process.env.CHROMIUM_BIN||undefined,
  args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']
})
const profile={...devices['iPhone 13'],locale:'uk-UA',viewport:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:'block'}
const run=String(process.env.ONLY||'faces,hair,beard,live').split(',')
const selection=gender=>({name:gender==='male'?'Марко':'Міра',gender,skin:'#bd8366',
  hair:gender==='male'?'crop':'bob',hairColor:gender==='male'?'#27201d':'#56311f',
  outfit:gender==='male'?'formal':'home',clothes:gender==='male'?'#6c8477':'#bd7962',beard:'stubble'})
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
  await page.goto((options.baseUrl??url)+'?'+new URLSearchParams(options.params??{}))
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
  label(13,30,'ТИХО ВДОМА · ПЕРЕВІРКА V17',11,'#ddbe91',700)+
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
    face:[.19,.11,.62,.75],hair:[.14,.17,.72,.72],hairTips:[.176,.39,.66,.49],beard:[.17,.265,.66,.72],body:[.309,.009,.382,.982],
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
    await expect(canvas).toHaveAttribute('data-face-identity',String(i),{timeout:25000})
    if(gender==='male')await expect(canvas).toHaveAttribute('data-beard','stubble')
    await expect(page.getByRole('slider',{name:'Вік',exact:true})).toHaveValue(String(apparentAge(preset)))
    const [x,y]=[[12,90],[200,90],[12,329],[200,329],[106,567]][i]
    const input=await crop(page,'face',178,202)
    frames.push({input,left:x,top:y})
    svg+=framed(x,y,178,202,`${i+1}  ·  ${apparentAge(preset)} р.`)
    presets.push({preset:i+1,age:apparentAge(preset),keys:preset})
    console.log(gender,'portrait',i+1,apparentAge(preset))
  }
  svg+=label(195,831,'ОДНАКОВЕ СВІТЛО  /  390 × 844',10,'#c7af91',500,'middle')
  const file='faces-'+(gender==='male'?'man':'woman')+'.jpg'
  await compose(file,svg,frames)
  const load=await finish()
  expect(load.files.filter(f=>f==='customization-v15.glb')).toHaveLength(1)
  return {file,presets,load}
}
async function hairComparison(){
  if(!referenceUrl)throw Error('Provide REFERENCE_URL for the verified v13 preview build')
  const frames=[],loads=[]
  let svg=backgrounds('Каре: v13 і v17')
  for(const [i,old] of [true,false].entries()){
    const data=await newView('female',{baseUrl:old?referenceUrl:url,
      params:{emotion:'joy',...(old?{}:{custom:'compare-hair'})}})
    await expect(data.canvas).toHaveAttribute('data-life-emotion',/^joy:0\.[89]/,{timeout:35000})
    const x=i===0?12:200,caption=old?'V13 · оригінал':'V17 · відновлене каре'
    frames.push({input:await crop(data.page,'hair',178,326),left:x,top:101},
      {input:await crop(data.page,'hairTips',178,250),left:x,top:510})
    svg+=framed(x,101,178,326,caption)+framed(x,510,178,250,'М’який край каре')
    loads.push({version:old?'v13':'v17',loading:await data.finish()})
  }
  svg+=label(195,831,'ТЕ САМЕ КАРЕ, КОЛІР І СВІТЛО',10,'#c7af91',500,'middle')
  await compose('hair-v13-v17.jpg',svg,frames)
  return {reference:'life-v13 @ 676d4749ef665e54aa5399dd5d0463958c294057',style:'bob',color:'#56311f',loads}
}

async function beardReview(){
  const view=await newView('male',{params:{custom:'sheet',phase:0}})
  const {page,button,edit,canvas,finish}=view
  await edit()
  await button('02 · Обличчя').click()
  await expect(canvas).toHaveAttribute('data-beard','stubble',{timeout:35000})
  const photo=await crop(page,'beard',350,540)
  const art=backgrounds('Дрібна темна щетина')+framed(20,107,350,540,'М’який край на щоці та шиї')+
    label(195,831,'КРУПНИЙ ПЛАН  /  390 × 844',10,'#c7af91',500,'middle')
  await compose('stubble-close.jpg',art,[{input:photo,left:20,top:107}])
  await button('Чисто виголений').click()
  await expect(canvas).toHaveAttribute('data-beard','shaved')
  return {file:'stubble-close.jpg',cleanOption:'passed',loading:await finish()}
}

async function live(){
  const {page,button,edit,canvas,finish}=await newView('male')
  await edit()
  await button('02 · Обличчя').click()
  await expect(canvas).toHaveAttribute('data-custom-face','active',{timeout:35000})
  const preset=page.locator('.face-presets:not(.beard-presets) button').nth(3)
  await preset.click()
  await expect(canvas).toHaveAttribute('data-face-identity','3')
  await button('Чисто виголений').click()
  await expect(canvas).toHaveAttribute('data-beard','shaved')
  await button('Легка щетина').click()
  await button('Обрати стиль').click()
  await button('Увійти до кімнати').click()
  await expect(canvas).toBeVisible({timeout:45000})
  await expect(canvas).toHaveAttribute('data-face-identity','3',{timeout:25000})
  await expect(canvas).toHaveAttribute('data-custom-face','active',{timeout:25000})
  await page.waitForFunction(()=>Number(document.querySelector('canvas')?.dataset.blink)>=.85,null,{timeout:20000})
  await button('Чат').click()
  await page.getByRole('textbox',{name:'Повідомлення'}).fill('Я отримав чудову новину, мене підвищили!')
  await button('Надіслати').click()
  await expect(canvas).toHaveAttribute('data-life-emotion',/^joy:0\.9/,{timeout:25000})
  await expect(canvas).toHaveAttribute('data-face-identity','3')
  await button('Закрити').click()
  await button('Оформити кімнату').click()
  await button('Тепла скандинавська').click()
  const scene=page.locator('.companion-canvas')
  await expect(scene).toHaveAttribute('data-room-style','scandinavian',{timeout:30000})
  await button('Рослина').click()
  await expect(scene).toHaveAttribute('data-room-decor','plant',{timeout:30000})
  return {loading:await finish()}
}
try{
  await mkdir(out,{recursive:true})
  for(const address of [url,...(run.includes('hair')&&referenceUrl?[referenceUrl]:[])]){
    for(let i=0;i<80;i++){
      try{if((await fetch(address)).ok)break}catch{}
      await new Promise(r=>setTimeout(r,150))
    }
  }
  if(run.includes('faces')){
    meta.faceSheets=[]
    for(const gender of ['female','male'])meta.faceSheets.push(await faceSheet(gender))
  }
  if(run.includes('hair'))meta.hair=await hairComparison()
  if(run.includes('beard'))meta.beard=await beardReview()
  if(run.includes('live'))meta.live=await live()
  await writeFile(join(out,'audit-'+run.join('-')+'.json'),JSON.stringify(meta,null,2)+'\n')
}finally{
  await browser.close()
  server?.kill()
}
