import {chromium,webkit,devices,expect} from '@playwright/test'
import sharp from 'sharp'
import {mkdir,writeFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {join} from 'node:path'
import {apparentAge,facePresets} from '../src/avatarCustomization.js'

const CAT='cat-v22.glb',AGE='male-age-v22.webp'
const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/'
const out=process.env.REVIEW_OUT||'status/review/v22'
const server=process.env.REVIEW_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{stdio:'inherit'})
const safari=process.env.REVIEW_WEBKIT==='1'
const browser=safari?await webkit.launch({executablePath:process.env.WEBKIT_BIN||undefined}):await chromium.launch({
  executablePath:process.env.CHROMIUM_BIN||undefined,
  args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']
})
const profile={...devices['iPhone 13'],locale:'uk-UA',viewport:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:'block'}
const run=String(process.env.ONLY||'faces,coats,sleep,petting-wide,petting-close,live').split(',')
const selection=gender=>({name:gender==='male'?'Марко':'Міра',gender,skin:'#bd8366',
  hair:gender==='male'?'crop':'bob',hairColor:gender==='male'?'#422921':'#56311f',
  outfit:gender==='male'?'formal':'home',clothes:gender==='male'?'#6c8477':'#bd7962',beard:'stubble'})
const meta={viewport:[390,844],browser:(safari?'Playwright WebKit':'Chromium')+' / iPhone 13 profile'}

async function newView(gender,options={}){
  const page=await browser.newPage(profile)
  const files=[],errors=[],bytes=new Map(),reads=[]
  page.on('request',req=>{
    const f=new URL(req.url()).pathname
    if(f.endsWith('.glb')||f.endsWith(AGE))files.push(f.split('/').at(-1))
  })
  page.on('response',resp=>{
    const f=new URL(resp.url()).pathname
    if(f.endsWith('.glb')||f.endsWith(AGE)){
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
  label(13,30,'ТИХО ВДОМА · ПЕРЕВІРКА V22',11,'#ddbe91',700)+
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
    face:[.16,.11,.68,.75],catCoat:[.06,.215,.88,.57],
    eyeShape:[.205,.34,.59,.30],nose:[.225,.385,.55,.355],lips:[.23,.54,.54,.33],
    jaw:[.17,.515,.66,.35],brows:[.22,.28,.56,.31],age:[.21,.255,.58,.54]
  }
  const [x,y,w,h]=areas[kind]
  const cut={left:Math.round(size.width*x),top:Math.round(size.height*y),
    width:Math.round(size.width*w),height:Math.round(size.height*h)}
  return sharp(image).extract(cut).resize(width,height,{fit:kind==='catCoat'?'cover':'contain',background:'#29362c'}).toBuffer()
}
async function faceSheet(gender='male'){
  const {page,button,canvas,edit,files,finish}=await newView(gender,{params:{custom:'sheet'}})
  expect(files).not.toContain('customization-v15.glb')
  await edit()
  await button('02 · Обличчя').click()
  await expect(canvas).toHaveAttribute('data-custom-face','active',{timeout:35000})
  await expect(canvas).toHaveAttribute('data-lip-slider','0')
  const frames=[],presets=[]
  let svg=backgrounds(gender==='male'?'П’ять облич · чоловік':'П’ять облич · жінка')
  for(const [i,preset] of facePresets(gender).entries()){
    const btn=page.locator('.face-presets button').nth(i)
    await btn.click()
    await expect(btn).toHaveAttribute('aria-pressed','true')
    await expect(canvas).toHaveAttribute('data-face-identity',String(i),{timeout:25000})
    if(gender==='male')await expect(canvas).toHaveAttribute('data-beard','stubble')
    await expect(page.getByRole('slider',{name:'Вік',exact:true})).toHaveValue(String(apparentAge(preset)))
    await expect(canvas).toHaveAttribute('data-lip-slider','0')
    if(gender==='male'){
      if(preset.age<=0)expect(files).not.toContain(AGE)
      await expect(canvas).toHaveAttribute('data-male-age-amount',Math.max(0,preset.age).toFixed(3),{timeout:25000})
    }
    const expectedWeights=[preset.age,Math.max(0,preset.age),...[1,2,3,4].map(key=>+(key===i))]
      .map(value=>value.toFixed(3)).join(',')
    await expect(canvas).toHaveAttribute('data-custom-weights',expectedWeights,{timeout:25000})
    await expect(canvas).toHaveAttribute('data-blink','0.000',{timeout:25000})
    await expect(canvas).toHaveAttribute('data-mouth-shapes','0.0000,0.0000,0.0000,0.0000',{timeout:25000})
    const framesSeen=await canvas.evaluate(node=>new Promise(resolve=>{
      const values=[]
      const read=()=>{values.push(node.dataset.customWeights);if(values.length===12)resolve(values);else requestAnimationFrame(read)}
      requestAnimationFrame(read)
    }))
    expect([...new Set(framesSeen)]).toEqual([expectedWeights])
    const sample=await canvas.evaluate(node=>({blink:node.dataset.blink,mouth:node.dataset.mouthShapes,weights:node.dataset.customWeights}))
    expect(sample).toEqual({blink:'0.000',mouth:'0.0000,0.0000,0.0000,0.0000',weights:expectedWeights})
    const [x,y]=[[12,90],[200,90],[12,329],[200,329],[106,567]][i]
    const input=await crop(page,'face',178,202)
    frames.push({input,left:x,top:y})
    svg+=framed(x,y,178,202,`${i+1}  ·  ${apparentAge(preset)} р.`)
    presets.push({preset:i+1,age:apparentAge(preset),keys:preset,sample})
    console.log(gender,'portrait',i+1,apparentAge(preset))
  }
  svg+=label(195,831,'ОДНАКОВЕ СВІТЛО  /  390 × 844',10,'#c7af91',500,'middle')
  const file='faces-'+(gender==='male'?'man':'woman')+'.jpg'
  await compose(file,svg,frames)
  const load=await finish()
  expect(load.files.filter(f=>f==='customization-v15.glb')).toHaveLength(1)
  return {file,presets,load}
}


const footer=text=>label(195,831,text,10,'#c7af91',500,'middle')
const coats=[['ginger','Рудий'],['gray','Сірий таббі'],['black-white','Чорно-білий']]
async function chooseCoat(view,name,id){
  await view.button('Кіт').click()
  await view.button(name).click()
  await expect(view.canvas).toHaveAttribute('data-pet-coat',id,{timeout:35000})
  await expect(view.canvas).toHaveAttribute('data-pet-mode','walk',{timeout:25000})
}
async function chooseAction(view,name,mode){
  await view.button('Кіт').click()
  await view.button(name).click()
  await expect(view.canvas).toHaveAttribute('data-pet-mode',mode,{timeout:35000})
}
async function coatSheet(){
  let svg=backgrounds('Три забарвлення кота')
  const frames=[],loading=[]
  for(const [column,focus] of ['coat-front','coat-side'].entries()){
    const view=await newView('male',{params:{'pet-focus':focus,'pet-phase':.26}})
    expect(view.files).not.toContain(CAT)
    for(const [row,[id,name]] of coats.entries()){
      await chooseCoat(view,name,id)
      const x=12+188*column,y=92+237*row
      frames.push({input:await crop(view.page,'catCoat',178,202),left:x,top:y})
      svg+=framed(x,y,178,202,column===0?name:'Профіль')
    }
    expect(view.files.filter(f=>f===CAT)).toHaveLength(1)
    loading.push(await view.finish())
  }
  svg+=footer('АНФАС І ПРОФІЛЬ  /  390 × 844')
  await compose('cat-coats.jpg',svg,frames)
  return {file:'cat-coats.jpg',loading}
}
const scenes={
  'petting-wide':{mode:'pet',name:'Погладити кота',phase:.350,file:'cat-petting-1.jpg'},
  'petting-close':{mode:'pet',name:'Погладити кота',phase:.590,focus:'pet-close',file:'cat-petting-2.jpg'},
  sleep:{mode:'sleep',name:'Спить на лежанці',phase:.45,focus:'sleep-close',file:'cat-sleep.jpg'},
}
async function roomShot(key){
  const shot=scenes[key]
  const params={'pet-phase':shot.phase}
  if(shot.focus)params['pet-focus']=shot.focus
  const view=await newView('male',{params})
  await chooseCoat(view,shot.mode==='sleep'?'Сірий таббі':'Рудий',shot.mode==='sleep'?'gray':'ginger')
  await chooseAction(view,shot.name,shot.mode)
  if(shot.mode==='pet'){
    await expect(view.canvas).toHaveAttribute('data-pet-actor-clip','pet_cat_man',{timeout:25000})
    await expect(view.canvas).toHaveAttribute('data-pet-actor','petting')
    await expect(view.canvas).toHaveAttribute('data-pet-clip','cat_petting')
    await expect(view.canvas).toHaveAttribute('data-pet-phase',shot.phase.toFixed(3))
  }else await expect(view.canvas).toHaveAttribute('data-pet-clip','cat_sleep')
  await expect(view.canvas).toHaveAttribute('data-pet-eyes-closed',/^(1\.000|0\.9[89][0-9])$/)
  await view.page.waitForTimeout(420)
  const frame=await view.canvas.evaluate(n=>({...n.dataset}))
  await view.page.screenshot({path:join(out,shot.file),type:'jpeg',quality:94,animations:'disabled',scale:'css'})
  return {file:shot.file,frame,loading:await view.finish()}
}
async function live(){
  const view=await newView('female')
  expect(view.files).not.toContain(CAT)
  await view.button('Кіт').click()
  await expect(view.button('Рудий')).toBeVisible()
  expect(view.files).not.toContain(CAT)
  await view.button('Закрити').click()
  await chooseCoat(view,'Чорно-білий','black-white')
  await expect(view.canvas).toHaveAttribute('data-pet-clip','cat_walk_in_place')
  const at=await view.canvas.getAttribute('data-pet-position')
  await view.page.waitForFunction(before=>document.querySelector('canvas')?.dataset.petPosition!==before,at,{timeout:10000})
  for(const [label,mode,clip] of [
    ['Треться об ногу','rub','cat_rub'],['Грається з м’ячиком','play','cat_play'],
    ['Муркоче','purr','cat_purr'],['Погладити кота','pet','cat_petting']
  ]){
    await chooseAction(view,label,mode)
    await expect(view.canvas).toHaveAttribute('data-pet-clip',clip)
  }
  await expect(view.canvas).toHaveAttribute('data-pet-actor-clip','pet_cat_woman')
  const sampleSynchronization=()=>view.canvas.evaluate(node=>new Promise(resolve=>{
    const sampled=[]
    const cycle=()=>{
      const {petPhase,petActorPhase}=node.dataset
      sampled.push([petPhase,petActorPhase])
      if(sampled.length===20)resolve(sampled);else requestAnimationFrame(cycle)
    }
    requestAnimationFrame(cycle)
  }))
  const phases=await sampleSynchronization()
  expect(phases.every(([cat,human])=>cat!==''&&cat===human),JSON.stringify(phases)).toBe(true)
  expect(new Set(phases.map(([cat])=>cat)).size).toBeGreaterThan(1)

  await view.page.emulateMedia({reducedMotion:'reduce'})
  await expect(view.canvas).toHaveAttribute('data-pet-phase','0.350')
  await expect(view.canvas).toHaveAttribute('data-pet-actor-phase','0.350')
  await view.button('Кіт').click()
  await view.button('Без кота').click()
  await expect(view.roomView).toHaveAttribute('data-pet-selected','none')
  expect(view.files.filter(f=>f===CAT)).toHaveLength(1)
  expect(view.files).not.toContain(AGE)
  const loading=await view.finish()
  expect(loading.bytes[CAT]).toBeLessThanOrEqual(400000)
  return {loading,coldCatRequests:0,walkMovement:'passed',checked:['rub','play','purr','female pet phase lock','reduced motion contact still','disable']}
}
try{
  await mkdir(out,{recursive:true})
  for(let i=0;i<80;i++){
    try{if((await fetch(url)).ok)break}catch{}
    await new Promise(r=>setTimeout(r,150))
  }
  if(run.includes('faces'))meta.faces=await faceSheet()
  if(run.includes('coats'))meta.coats=await coatSheet()
  for(const key of ['sleep','petting-wide','petting-close'])if(run.includes(key))meta[key]=await roomShot(key)
  if(run.includes('live'))meta.live=await live()
  const audit=process.env.REVIEW_AUDIT??'audit-'+run.join('-')+'.json'
  await writeFile(join(out,audit),JSON.stringify(meta,null,2)+'\n')
}finally{
  await browser.close()
  server?.kill()
}
