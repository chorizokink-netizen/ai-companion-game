import {chromium,webkit,devices,expect} from '@playwright/test'
import {mkdir,writeFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {join} from 'node:path'

const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/'
const output=process.env.REVIEW_OUT||'status/review/v12'
const server=process.env.REVIEW_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{stdio:'inherit'})
const safari=process.env.REVIEW_WEBKIT==='1'
const browser=safari?await webkit.launch({executablePath:process.env.WEBKIT_BIN||undefined}):await chromium.launch({
  executablePath:process.env.CHROMIUM_BIN||undefined,
  args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']
})
const profile={...devices['iPhone 13'],locale:'uk-UA',viewport:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:'block'}
const stageTitle={movie:'Вечір кіно',cook:'Готуємо разом',game:'Настільна гра',tea:'Чай біля вікна'}
const cases=[
  {file:'movie-woman',gender:'female',id:'movie',params:{phase:.18}},
  {file:'movie-man',gender:'male',id:'movie',params:{phase:.45}},
  {file:'walk-01-departure',gender:'female',id:'cook',params:{walkmark:1}},
  {file:'walk-02-across-room',gender:'female',id:'cook',params:{walkmark:3}},
  {file:'walk-03-kitchen-approach',gender:'male',id:'cook',params:{walkmark:4}},
  {file:'emotion-01-joy',gender:'female',params:{emotion:'joy'}},
  {file:'emotion-02-thought',gender:'male',params:{emotion:'thought'}},
  {file:'emotion-03-sadness',gender:'female',params:{emotion:'sadness'}},
  {file:'emotion-04-surprise',gender:'male',params:{emotion:'surprise'}},
  {file:'emotion-05-shy-smile',gender:'female',params:{emotion:'shySmile'}},
  {file:'gesture-01-nod',gender:'male',params:{gesture:'Chat_Nod'}},
  {file:'gesture-02-open-hand',gender:'female',params:{gesture:'Chat_HandGesture'}},
]
const results=[]
const parts=p=>p.split('/').at(-1)
const activityFile=file=>file.includes('/activities/')&&!file.endsWith('/life-v12.glb')
const isShared=file=>file.endsWith('/life-v12.glb')
const shape=(files,id)=>files.filter(activityFile).map(parts).every(file=>file.startsWith(id))

async function pageFor(gender){
  const page=await browser.newPage(profile)
  const requests=[],errors=[],transfers=new Map(),measures=[]
  page.on('request',req=>{
    const path=new URL(req.url()).pathname
    if(path.endsWith('.glb'))requests.push(path)
  })
  page.on('response',response=>{
    const path=new URL(response.url()).pathname
    if(!path.endsWith('.glb'))return
    if(!response.ok())errors.push(response.status()+' '+path)
    else measures.push(response.body().then(body=>transfers.set(parts(path),body.length)).catch(err=>errors.push(String(err))))
  })
  page.on('pageerror',err=>errors.push(String(err)))
  page.on('console',m=>{if(/error|warning/.test(m.type())&&/THREE|shader|WebGL/i.test(m.text()))errors.push(m.text())})
  await page.addInitScript(avatar=>{
    localStorage.setItem('tykho:age','true')
    localStorage.setItem('tykho:preferences',JSON.stringify({language:'uk'}))
    localStorage.setItem('tykho:avatar',JSON.stringify(avatar))
  },{name:gender==='male'?'Марко':'Міра',gender,hair:gender==='male'?'crop':'bob',outfit:gender==='male'?'sweater':'home',
    hairColor:gender==='male'?'#27201d':'#56311f',clothes:gender==='male'?'#6c8477':'#bd7962'})
  const canvas=page.locator('.companion-canvas[data-scene-ready=true] canvas')
  const button=name=>page.getByRole('button',{name,exact:true})
  const choose=async(id)=>{
    await button('Разом').click()
    await page.getByRole('button',{name:new RegExp(stageTitle[id])}).click()
  }
  return {page,canvas,button,choose,requests,errors,transfers,measures}
}

try{
  await mkdir(output,{recursive:true})
  for(let i=0;i<80;i++){
    try{if((await fetch(url)).ok)break}catch{}
    await new Promise(r=>setTimeout(r,150))
  }
  for(const sample of cases){
    if(process.env.ONLY&&!process.env.ONLY.split(',').some(key=>sample.file.includes(key)))continue
    const {page,canvas,button,choose,requests,errors,transfers,measures}=await pageFor(sample.gender)
    await page.goto(url+'?'+new URLSearchParams(sample.params))
    await expect(canvas).toBeVisible({timeout:45000})
    const cold=requests.slice()
    expect(cold.filter(activityFile)).toEqual([])
    if(sample.id){
      await choose(sample.id)
      if(sample.params.walkmark)await expect(canvas).toHaveAttribute('data-journey-still','true',{timeout:55000})
      else{
        await expect(canvas).toHaveAttribute('data-activity-motion',sample.id,{timeout:35000})
        await button('Увімкнути фільм').click()
      }
      expect(shape(requests,sample.id)).toBe(true)
    }else if(sample.params.emotion){
      await expect(canvas).toHaveAttribute('data-life-emotion',new RegExp('^'+sample.params.emotion+':0\\.(8|9)'),{timeout:25000})
    }else{
      await expect(canvas).toHaveAttribute('data-life-gesture',new RegExp('^'+sample.params.gesture+':'),{timeout:25000})
    }
    await page.waitForTimeout(500)
    await page.screenshot({path:join(output,sample.file+'.jpg'),type:'jpeg',quality:94,animations:'disabled',timeout:45000})
    await Promise.all(measures)
    expect(errors).toEqual([])
    const frame=await canvas.evaluate(node=>({...node.dataset}))
    results.push({...sample,frame,transfers:Object.fromEntries(transfers),errors})
    await page.close()
    console.log(sample.file,frame)
  }
  let live
  if(process.env.LIVE!=='0'&&(!process.env.ONLY||process.env.LIVE==='1')){
    const {page,canvas,button,choose,requests,errors,transfers,measures}=await pageFor('female')
    await page.goto(url)
    await expect(canvas).toBeVisible({timeout:45000})
    expect(requests.filter(path=>path.includes('/activities/'))).toEqual([])
    const observed=[]
    // Sample all kinds of stage-to-stage travel and reuse the stage cache.
    for(const id of ['cook','movie','game','tea','cook']){
      const start=requests.length
      await choose(id)
      await expect(canvas).toHaveAttribute('data-journey-to',id,{timeout:25000})
      await expect(canvas).toHaveAttribute('data-journey','walk',{timeout:25000})
      const startWalk=await canvas.evaluate(node=>[node.dataset.walkX,node.dataset.walkZ])
      if(id!=='cook')await expect(canvas).toHaveAttribute('data-journey','sit',{timeout:60000})
      await expect(canvas).toHaveAttribute('data-journey','arrived',{timeout:60000})
      await expect(canvas).toHaveAttribute('data-activity-motion',id,{timeout:25000})
      const loaded=requests.slice(start).filter(activityFile)
      expect(shape(loaded,id)).toBe(true)
      if(observed.some(stage=>stage.id===id))expect(loaded).toEqual([])
      else expect(loaded).toHaveLength(2)
      observed.push({id,startWalk,loaded:loaded.map(parts)})
      console.log('live route arrived',id,loaded.map(parts))
    }
    await page.getByRole('button',{name:'Повернутися до кімнати'}).click()
    await expect(canvas).toHaveAttribute('data-journey-to','room',{timeout:20000})
    await expect(canvas).toHaveAttribute('data-journey','arrived',{timeout:60000})
    await button('Чат').click()
    await page.getByRole('textbox',{name:'Повідомлення'}).fill('Я отримала чудову новину, мене підвищили!')
    await button('Надіслати').click()
    await expect(canvas).toHaveAttribute('data-life-emotion',/^joy:0\.[89]/,{timeout:15000})
    await expect(canvas).toHaveAttribute('data-life-gesture',/^Chat_(Nod|HandGesture):/,{timeout:15000})
    await Promise.all(measures)
    expect(errors).toEqual([])
    expect(requests.filter(isShared)).toHaveLength(1)
    expect(transfers.get('life-v12.glb')).toBeLessThanOrEqual(1_000_000)
    live={observed,transfers:Object.fromEntries(transfers),errors}
    console.log('live route, chat cues and cache verified')
    await page.close()
  }
  const resultsPath=join(output,process.env.ONLY?'partial-results.json':'results.json')
  await writeFile(resultsPath,JSON.stringify({viewport:[390,844],browser:(safari?'Playwright WebKit':'Chromium')+' / iPhone 13 profile',results,live},null,2)+'\n')
}finally{
  await browser.close()
  server?.kill()
}
