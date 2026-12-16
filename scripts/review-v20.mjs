import {chromium,webkit,devices,expect} from '@playwright/test'
import sharp from 'sharp'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {apparentAge,facePresets} from '../src/avatarCustomization.js'

const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/'
const out=process.env.REVIEW_OUT||'status/review/v20'
const server=process.env.REVIEW_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{stdio:'inherit'})
const safari=process.env.REVIEW_WEBKIT==='1'
const browser=safari?await webkit.launch({executablePath:process.env.WEBKIT_BIN||undefined}):await chromium.launch({
  executablePath:process.env.CHROMIUM_BIN||undefined,
  args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']
})
const profile={...devices['iPhone 13'],locale:'uk-UA',viewport:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:'block'}
const run=String(process.env.ONLY||'faces,mouth,emotions,live,control').split(',')
const selection=gender=>({name:gender==='male'?'Марко':'Міра',gender,skin:'#bd8366',
  hair:gender==='male'?'crop':'bob',hairColor:gender==='male'?'#422921':'#56311f',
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
  label(13,30,'ТИХО ВДОМА · ПЕРЕВІРКА V20',11,'#ddbe91',700)+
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
    face:[.19,.11,.62,.75],neutralMouth:[.08,.10,.84,.79],expressive:[.18,.08,.64,.76],
    eyeShape:[.205,.34,.59,.30],nose:[.225,.385,.55,.355],lips:[.23,.54,.54,.33],
    jaw:[.17,.515,.66,.35],brows:[.22,.28,.56,.31],age:[.21,.255,.58,.54]
  }
  const [x,y,w,h]=areas[kind]
  const cut={left:Math.round(size.width*x),top:Math.round(size.height*y),
    width:Math.round(size.width*w),height:Math.round(size.height*h)}
  return sharp(image).extract(cut).resize(width,height,{fit:'contain',background:'#29362c'}).toBuffer()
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

async function openFace(options={}){
  const view=await newView('male',options)
  await view.edit()
  await view.button('02 · Обличчя').click()
  await expect(view.canvas).toHaveAttribute('data-custom-face','active',{timeout:35000})
  return view
}
const footer=text=>label(195,831,text,10,'#c7af91',500,'middle')

async function mouthReview(){
  const view=await openFace({params:{custom:'male-mouth',phase:0},avatar:{beard:'shaved'}})
  await expect(view.canvas).toHaveAttribute('data-lip-slider','0')
  await expect(view.canvas).toHaveAttribute('data-mouth-shapes','0.0000,0.0000,0.0000,0.0000')
  const tight=await crop(view.page,'neutralMouth',366,320)
  const plain=await view.finish()
  const angled=await openFace({params:{custom:'sheet',phase:0},avatar:{beard:'shaved'}})
  const wide=await crop(angled.page,'expressive',366,306)
  const file='mouth-close.jpg'
  await compose(file,backgrounds('Рот у нейтральній позі')+
    framed(12,93,366,320,'Закриті губи · повзунок 0')+
    framed(12,453,366,306,'Нейтральний рот і кінчик носа')+footer('БЕЗ ЕМОЦІЇ  /  390 × 844'),
    [{input:tight,left:12,top:93},{input:wide,left:12,top:453}])
  return {file,loading:[plain,await angled.finish()]}
}
const expressions=[['joy','Радість'],['sadness','Сум'],['surprise','Здивування'],
  ['thought','Задума'],['shySmile','Сором’язлива усмішка']]
async function expressionSheet(){
  let svg=backgrounds('Міміка · чоловік')
  const frames=[],expressionsSeen=[]
  for(const [i,[emotion,caption]] of expressions.entries()){
    const view=await newView('male',{params:{custom:'portrait',emotion},avatar:{beard:'shaved'}})
    await expect(view.canvas).toHaveAttribute('data-life-emotion',new RegExp('^'+emotion+':0\\.9'),{timeout:40000})
    const data=await view.canvas.evaluate(n=>({...n.dataset}))
    expect(data.mouthShapes).toBe('0.0000,0.0000,0.0000,0.0000')
    const [x,y]=[[12,90],[200,90],[12,329],[200,329],[106,567]][i]
    svg+=framed(x,y,178,202,caption)
    frames.push({input:await crop(view.page,'expressive',178,202),left:x,top:y})
    expressionsSeen.push({emotion,weight:data.lifeEmotion,gaze:data.lifeGaze,loading:await view.finish()})
    console.log(emotion,data.lifeEmotion)
  }
  const file='emotions-man.jpg'
  await compose(file,svg+footer('П’ЯТЬ ВИРАЗІВ  /  390 × 844'),frames)
  return {file,expressions:expressionsSeen}
}
async function controlReview(){
  if(!process.env.CONTROL_MPFB2||!process.env.CONTROL_AVATAR||!process.env.CONTROL_META)
    throw Error('Provide CONTROL_MPFB2, CONTROL_AVATAR and CONTROL_META matched Blender outputs.')
  const [clean,game,control]=await Promise.all([
    sharp(process.env.CONTROL_MPFB2).resize(366,313,{fit:'contain',background:'#29362c'}).toBuffer(),
    sharp(process.env.CONTROL_AVATAR).resize(366,313,{fit:'contain',background:'#29362c'}).toBuffer(),
    readFile(process.env.CONTROL_META,'utf8').then(JSON.parse)
  ])
  expect(control.control.appliedTargets).toEqual([])
  expect(control.render.material).toBe('identical white diffuse, no texture')
  const target=control.samples['game-neutral-clay-front']
  expect(target.displayedShapeKeys).toBe(0)
  expect(target.sourceSha256).toBe(createHash('sha256').update(await readFile('public/models/man.glb')).digest('hex'))
  for(const name of ['nose','mouth']){
    expect(target.comparisonSurfaceDepthMm[name].sampleCount).toBeGreaterThanOrEqual(300)
    expect(target.comparisonSurfaceDepthMm[name].p90Mm).toBeLessThan(1)
  }
  const file='mpfb2-v20-neutral.jpg'
  await compose(file,backgrounds('MPFB2 і наш нейтральний')+
    framed(12,91,366,313,'Чиста MPFB2 · без шейп-кеїв')+
    framed(12,449,366,313,'V20 · нейтральна геометрія')+
    footer('БІЛИЙ МАТЕРІАЛ  /  ОДНАКОВЕ СВІТЛО'),
    [{input:clean,left:12,top:91},{input:game,left:12,top:449}])
  return {file,control}
}
async function live(){
  const {page,button,edit,canvas,finish}=await newView('male')
  await edit()
  await button('02 · Обличчя').click()
  await expect(canvas).toHaveAttribute('data-custom-face','active',{timeout:35000})
  const preset=page.locator('.face-presets:not(.beard-presets) button').nth(4)
  await preset.click()
  await expect(canvas).toHaveAttribute('data-face-identity','4')
  // Exercise all six real face controls at both endpoints before switching
  // back to a named preset. Keyboard changes flow through the normal editor.
  for(const name of ['Форма очей','Ніс','Губи','Щелепа','Брови','Вік']){
    const slider=page.getByRole('slider',{name,exact:true})
    for(const [key,attr] of [['Home','min'],['End','max']]){
      await slider.press(key)
      await expect(slider).toHaveValue(await slider.getAttribute(attr))
    }
  }
  await preset.click()
  await button('Чисто виголений').click()
  await expect(canvas).toHaveAttribute('data-beard','shaved')
  await button('Легка щетина').click()
  await button('Обрати стиль').click()
  await button('Увійти до кімнати').click()
  await expect(canvas).toBeVisible({timeout:45000})
  await expect(canvas).toHaveAttribute('data-face-identity','4',{timeout:25000})
  await expect(canvas).toHaveAttribute('data-custom-face','active',{timeout:25000})
  await page.waitForFunction(()=>Number(document.querySelector('canvas')?.dataset.blink)>=.85,null,{timeout:20000})
  await page.waitForFunction(()=>document.querySelector('canvas')?.dataset.mouthShapes===
    '0.0000,0.0000,0.0000,0.0000',null,{timeout:20000})
  const neutral=await canvas.evaluate(node=>({mouth:node.dataset.mouthShapes,lips:node.dataset.lipSlider}))
  expect(neutral.lips).toBe('0')
  await button('Чат').click()
  await page.getByRole('textbox',{name:'Повідомлення'}).fill('Я отримав чудову новину, мене підвищили!')
  await button('Надіслати').click()
  await expect(canvas).toHaveAttribute('data-life-emotion',/^joy:0\.9/,{timeout:25000})
  await expect(canvas).toHaveAttribute('data-face-identity','4')

  await button('Закрити').click()
  return {neutral,blink:'passed',chat:'joy',sliderEndpoints:12,loading:await finish()}
}

try{
  await mkdir(out,{recursive:true})
  for(let i=0;i<80;i++){
    try{if((await fetch(url)).ok)break}catch{}
    await new Promise(r=>setTimeout(r,150))
  }
  if(run.includes('faces'))meta.faces=await faceSheet()
  if(run.includes('mouth'))meta.mouth=await mouthReview()
  if(run.includes('emotions'))meta.emotions=await expressionSheet()
  if(run.includes('live'))meta.live=await live()
  if(run.includes('control'))meta.control=await controlReview()
  await writeFile(join(out,'audit-'+run.join('-')+'.json'),JSON.stringify(meta,null,2)+'\n')
}finally{
  await browser.close()
  server?.kill()
}
