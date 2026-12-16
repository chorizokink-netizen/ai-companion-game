import {chromium,webkit,devices,expect} from '@playwright/test'
import {mkdir,writeFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {join} from 'node:path'

const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/'
const output=process.env.REVIEW_OUT||'status/review/v10'
const server=process.env.REVIEW_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{stdio:'inherit'})
const safari=process.env.REVIEW_WEBKIT==='1'
const browser=safari?await webkit.launch({executablePath:process.env.WEBKIT_BIN||undefined}):await chromium.launch({
  executablePath:process.env.CHROMIUM_BIN||undefined,
  args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']
})
const profile={...devices['iPhone 13'],locale:'uk-UA',viewport:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:'block'}
const patterns={cook:'Готуємо разом',movie:'Вечір кіно',game:'Настільна гра'}
const cases=[
  {file:'cook-woman-chop',gender:'female',id:'cook',phase:.125},
  {file:'cook-man-stir',gender:'male',id:'cook',phase:.63},
  {file:'movie-woman',gender:'female',id:'movie',phase:.18},
  {file:'movie-man',gender:'male',id:'movie',phase:.48},
  {file:'game-woman-think',gender:'female',id:'game',phase:.11},
  {file:'game-man-move',gender:'male',id:'game',phase:.415},
  {file:'hand-spoon-close',gender:'male',id:'cook',phase:.63,detail:'hand'},
  {file:'hairline-close',gender:'female',phase:.1,detail:'hair'}
]
const results=[]
try{
  await mkdir(output,{recursive:true})
  for(let i=0;i<80;i++){
    try{if((await fetch(url)).ok)break}catch{}
    await new Promise(r=>setTimeout(r,150))
  }
  for(const sample of cases){
    if(process.env.ONLY&&!process.env.ONLY.split(',').some(key=>sample.file.includes(key)))continue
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
      const length=Number(response.headers()['content-length'])
      if(length)transfers.set(path,length)
      else if(response.ok())measures.push(response.body().then(body=>transfers.set(path,body.length)))
    })
    page.on('pageerror',err=>errors.push(String(err)))
    page.on('console',m=>{if(/error|warning/.test(m.type())&&/THREE|shader|WebGL/i.test(m.text()))errors.push(m.text())})
    await page.addInitScript(({avatar,detail})=>{
      localStorage.setItem('tykho:age','true')
      localStorage.setItem('tykho:preferences',JSON.stringify({language:'uk'}))
      if(detail!=='hair')localStorage.setItem('tykho:avatar',JSON.stringify(avatar))
    },{detail:sample.detail,avatar:{name:sample.gender==='male'?'Марко':'Міра',gender:sample.gender,
      hair:sample.gender==='male'?'crop':'bob',outfit:sample.gender==='male'?'sweater':'home',
      hairColor:sample.gender==='male'?'#27201d':'#56311f',clothes:sample.gender==='male'?'#6c8477':'#bd7962'}})
    const button=name=>page.getByRole('button',{name,exact:true})
    const canvas=page.locator('.companion-canvas[data-scene-ready=true] canvas')
    await page.goto(url+`?phase=${sample.phase}${sample.detail?'&detail='+sample.detail:''}`)
    await expect(canvas).toBeVisible({timeout:45000})
    const cold=requests.slice()
    expect(cold.filter(path=>path.includes('/activities/'))).toEqual([])
    if(sample.id){
      await button('Разом').click()
      await page.getByRole('button',{name:new RegExp(patterns[sample.id])}).click()
      await expect(canvas).toHaveAttribute('data-activity-motion',sample.id,{timeout:30000})
      if(sample.id==='movie')await button('Увімкнути фільм').click()
      const chosen=requests.filter(path=>path.includes('/activities/'))
      expect(chosen.length).toBeGreaterThanOrEqual(2)
      expect(chosen.every(path=>path.split('/').at(-1).startsWith(sample.id))).toBe(true)
      expect(new Set(chosen).size).toBe(chosen.length)
    }else{
      await button('Великий план обличчя').click()
      await expect(page.locator('[data-portrait-light=room]')).toBeVisible()
    }
    await expect(canvas).toBeVisible()
    const frame=await canvas.getAttribute('data-activity-time')
    await page.screenshot({path:join(output,sample.file+'.jpg'),type:'jpeg',quality:93,animations:'disabled',timeout:45000})
    await Promise.all(measures)
    expect(errors).toEqual([])
    results.push({...sample,frame,cold,requests,transfers:Object.fromEntries(transfers),errors})
    await page.close()
    console.log(sample.file,frame,requests.filter(path=>path.includes('/activities/')))
  }
  await writeFile(join(output,'results.json'),
    JSON.stringify({viewport:[390,844],browser:(safari?'Playwright WebKit':'Chromium')+' / iPhone 13 profile',results},null,2)+'\n')
}finally{
  await browser.close()
  server?.kill()
}
