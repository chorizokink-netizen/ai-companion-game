import {chromium,webkit,devices,expect} from '@playwright/test'
import sharp from 'sharp'
import {mkdir,writeFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {join} from 'node:path'

const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/'
const out=process.env.REVIEW_OUT||'status/review/v13'
const server=process.env.REVIEW_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{stdio:'inherit'})
const safari=process.env.REVIEW_WEBKIT==='1'
const browser=safari?await webkit.launch({executablePath:process.env.WEBKIT_BIN||undefined}):await chromium.launch({
  executablePath:process.env.CHROMIUM_BIN||undefined,
  args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']
})
const profile={...devices['iPhone 13'],locale:'uk-UA',viewport:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:'block'}
const poses=[['joy','Радість'],['sadness','Сум'],['surprise','Здивування'],['thought','Задума'],['shySmile','Сором’язлива усмішка']]
const facePositions=[[12,88],[200,88],[12,329],[200,329],[106,570]]
const cold=files=>files.filter(f=>f.includes('/activities/'))
const label=(x,y,text,size=13,color='#f2e3ca',weight=500,anchor='start')=>
  `<text x="${x}" y="${y}" font-family="DejaVu Sans, sans-serif" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${text}</text>`
const meta={viewport:[390,844],browser:(safari?'Playwright WebKit':'Chromium')+' / iPhone 13 profile',photos:[],faceSheets:[]}

async function newView(gender,params={}){
  const page=await browser.newPage(profile)
  const files=[],errors=[],bytes=new Map(),reads=[]
  page.on('request',req=>{
    const f=new URL(req.url()).pathname
    if(f.endsWith('.glb'))files.push(f)
  })
  page.on('response',resp=>{
    const f=new URL(resp.url()).pathname
    if(!f.endsWith('.glb'))return
    if(!resp.ok())errors.push(resp.status()+' '+f)
    else reads.push(resp.body().then(b=>bytes.set(f.split('/').at(-1),b.length)).catch(e=>errors.push(String(e))))
  })
  page.on('pageerror',e=>errors.push(String(e)))
  page.on('console',m=>{if(/error|warning/.test(m.type())&&/THREE|shader|WebGL/i.test(m.text()))errors.push(m.text())})
  await page.addInitScript(avatar=>{
    localStorage.setItem('tykho:age','true')
    localStorage.setItem('tykho:preferences',JSON.stringify({language:'uk'}))
    localStorage.setItem('tykho:avatar',JSON.stringify(avatar))
  },{name:gender==='male'?'Марко':'Міра',gender,hair:gender==='male'?'crop':'bob',outfit:gender==='male'?'sweater':'home',
    hairColor:gender==='male'?'#27201d':'#56311f',clothes:gender==='male'?'#6c8477':'#bd7962'})
  const canvas=page.locator('.companion-canvas[data-scene-ready=true] canvas')
  const button=name=>page.getByRole('button',{name,exact:true})
  const chooseMovie=async()=>{
    await button('Разом').click()
    await page.getByRole('button',{name:/Вечір кіно/}).click()
  }
  await page.goto(url+'?'+new URLSearchParams(params))
  await expect(canvas).toBeVisible({timeout:45000})
  const finish=async()=>{
    await Promise.all(reads)
    expect(errors).toEqual([])
    await page.close()
    return {files,bytes:Object.fromEntries(bytes),errors}
  }
  return {page,canvas,button,chooseMovie,finish,files}
}

async function cinema(gender){
  const {page,canvas,button,chooseMovie,finish,files}=await newView(gender,{phase:gender==='male'?.29:.24})
  expect(cold(files)).toEqual([])
  await chooseMovie()
  await expect(canvas).toHaveAttribute('data-activity-motion','movie',{timeout:35000})
  await button('Увімкнути фільм').click()
  await page.waitForTimeout(500)
  const file='movie-'+(gender==='male'?'man':'woman')+'.jpg'
  await page.screenshot({path:join(out,file),type:'jpeg',quality:94,animations:'disabled',timeout:45000})
  const frame=await canvas.evaluate(node=>({...node.dataset}))
  const loading=await finish()
  assertMovieFiles(loading.files)
  return {file,frame,loading}
}
function assertMovieFiles(files){
  const movie=cold(files).filter(f=>!f.endsWith('/life-v12.glb'))
  expect(movie).toHaveLength(2)
  expect(movie.every(f=>f.split('/').pop().startsWith('movie'))).toBe(true)
}
async function sheet(gender){
  const panels=[]
  const metrics=[]
  for(const [emotion] of poses){
    const {page,canvas,finish,files}=await newView(gender,{emotion})
    await expect(canvas).toHaveAttribute('data-life-emotion',new RegExp('^'+emotion+':0\\.9'),{timeout:35000})
    const frame=await canvas.evaluate(node=>({...node.dataset}))
    const [x,y]=frame.lifeGaze.split(',').map(Number)
    if(emotion==='thought')expect(x).toBeGreaterThan(.18)
    if(emotion==='shySmile')expect(y).toBeGreaterThan(.14)
    expect(cold(files).filter(f=>!f.endsWith('/life-v12.glb'))).toEqual([])
    const image=await page.locator('.companion-canvas').screenshot({type:'png',animations:'disabled'})
    const info=await sharp(image).metadata()
    const cut={left:Math.round(info.width*.145),top:Math.round(info.height*.188),
      width:Math.round(info.width*.75),height:Math.round(info.height*.63)}
    const panel=await sharp(image).extract(cut).resize(178,199,{fit:'cover',position:'centre'}).toBuffer()
    panels.push(panel)
    metrics.push({emotion,frame,loading:await finish()})
    console.log(gender,emotion,frame.lifeGaze)
  }
  const header='<rect width="390" height="844" fill="#19231e"/>'+
    label(13,30,'ТИХО ВДОМА · ПЕРЕВІРКА V13',11,'#ddbe91',700)+
    label(13,60,gender==='male'?'Міміка · чоловік':'Міміка · жінка',24,'#f2e3ca',700)+
    '<path d="M12 74h366M12 811h366" stroke="#887359" opacity=".8"/>'+
    label(195,831,'П’ЯТЬ ВИРАЗІВ  /  390 × 844',10,'#c7af91',500,'middle')
  const tiles=facePositions.map(([x,y],i)=>'<rect x="'+(x-1)+'" y="'+(y-1)+'" width="180" height="226" rx="3" fill="#29362c" stroke="#7b6c52" stroke-opacity=".75"/>'+
    label(x+89,y+216,poses[i][1],13,'#f2e3ca',600,'middle')).join('')
  const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="390" height="844">'+header+tiles+'</svg>')
  const file='emotions-'+(gender==='male'?'man':'woman')+'.jpg'
  await sharp(svg).composite(panels.map((input,i)=>({input,left:facePositions[i][0],top:facePositions[i][1]})))
    .jpeg({quality:94,mozjpeg:true}).toFile(join(out,file))
  return {file,metrics}
}

async function liveAudit(){
  const {page,canvas,button,chooseMovie,finish,files}=await newView('female')
  expect(cold(files)).toEqual([])
  await chooseMovie()
  for(const step of ['walk','sit','arrived'])await expect(canvas).toHaveAttribute('data-journey',step,{timeout:65000})
  await expect(canvas).toHaveAttribute('data-activity-motion','movie',{timeout:30000})
  await button('Повернутися до кімнати').click()
  for(const step of ['rise','walk','arrived'])await expect(canvas).toHaveAttribute('data-journey',step,{timeout:65000})
  await button('Чат').click()
  await page.getByRole('textbox',{name:'Повідомлення'}).fill('Я отримала чудову новину, мене підвищили!')
  await button('Надіслати').click()
  await expect(canvas).toHaveAttribute('data-life-emotion',/^joy:0\.9/,{timeout:20000})
  const loading=await finish()
  assertMovieFiles(loading.files)
  expect(cold(loading.files).filter(f=>f.endsWith('/life-v12.glb'))).toHaveLength(1)
  expect(loading.bytes['life-v12.glb']).toBeLessThanOrEqual(691780)
  return loading
}
try{
  await mkdir(out,{recursive:true})
  for(let i=0;i<80;i++){
    try{if((await fetch(url)).ok)break}catch{}
    await new Promise(r=>setTimeout(r,150))
  }
  const allowed=String(process.env.ONLY||'movie,faces,live').split(',')
  for(const gender of ['female','male']){
    if(allowed.includes('movie'))meta.photos.push(await cinema(gender))
    if(allowed.includes('faces'))meta.faceSheets.push(await sheet(gender))
  }
  if(allowed.includes('live'))meta.live=await liveAudit()
  await writeFile(join(out,'audit-'+allowed.join('-')+'.json'),JSON.stringify(meta,null,2)+'\n')
}finally{
  await browser.close()
  server?.kill()
}
