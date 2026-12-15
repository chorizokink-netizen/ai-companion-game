import {chromium, devices, expect} from '@playwright/test'
import {mkdir, writeFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
const url = process.env.REVIEW_URL || 'http://127.0.0.1:4173/ai-companion-game/'
const out = process.env.REVIEW_OUT || 'status/review/v3'
const server = process.env.REVIEW_URL ? null : spawn(process.execPath,['scripts/review-server.mjs'],{stdio:'inherit'})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox',...(process.env.REVIEW_SINGLE_PROCESS?['--single-process','--no-zygote','--disable-gpu-compositing']:[])]})
try {
  await mkdir(out,{recursive:true})
  const page = await browser.newPage({...devices['iPhone 13'], viewport:{width:390,height:844},deviceScaleFactor:1})
  await page.addInitScript(()=>{
    // Freeze only the render clock while capturing the already drawn frame.
    // SwiftShader otherwise competes with the screenshot compositor.
    const request=window.requestAnimationFrame.bind(window)
    const cancel=window.cancelAnimationFrame.bind(window)
    const held=new Map()
    let suspended=false, stamp=-1
    window.requestAnimationFrame=cb=>{
      if(!suspended)return request(cb)
      const id=stamp--
      held.set(id,cb)
      return id
    }
    window.cancelAnimationFrame=id=>id<0?held.delete(id):cancel(id)
    window.freezeReviewFrame=()=>{suspended=true}
    window.resumeReviewFrame=()=>{
      suspended=false
      for(const cb of held.values())request(cb)
      held.clear()
    }
  })
  const cdp=await page.context().newCDPSession(page)
  const errors = []
  page.on('pageerror',err=>errors.push(String(err)))
  page.on('response',res=>{if(res.status()>=400 && res.url().startsWith(url) && /\/models\//.test(res.url()))errors.push(res.status()+' '+res.url())})
  const button = name => page.getByRole('button',{name,exact:true})
  const click=async locator=>{await expect(locator).toBeVisible();await locator.click({force:true})}
  for(let i=0;i<60;i++){
    try { if((await fetch(url)).ok)break }catch{}
    await new Promise(resolve=>setTimeout(resolve,200))
  }
  await page.goto(url)
  await click(button('Мені є 18'))
  if(process.env.REVIEW_GENDER==='male')await click(button('Чоловік'))
  await click(button('Обрати стиль'))
  await click(button('Увійти до кімнати'))
  const shots=[]
  async function capture(file,name,delay=330){
    await expect(page.getByRole('heading',{name,exact:true})).toBeVisible()
    const canvas=page.locator('.companion-canvas[data-scene-ready="true"] canvas')
    await expect(canvas).toBeVisible({timeout:30000})
    const box=await canvas.boundingBox()
    if(!box||box.width<260||box.height<290)throw Error('Missing 3D viewport: '+name)
    if(await page.evaluate(()=>innerWidth!==390||innerHeight!==844||document.documentElement.scrollWidth>innerWidth))throw Error('Invalid portrait layout')
    await page.waitForTimeout(delay)
    await page.evaluate(()=>window.freezeReviewFrame())
    const {data}=await cdp.send('Page.captureScreenshot',{format:'jpeg',quality:92,captureBeyondViewport:false})
    await page.evaluate(()=>window.resumeReviewFrame())
    await writeFile(out+'/'+file,Buffer.from(data,'base64'))
    shots.push(file)
    console.log('Captured',file)
  }
  await capture('01-room.jpg',process.env.REVIEW_GENDER==='male'?'Лев вдома':'Міра вдома')
  const stages=[
    ['02-movie.jpg','Вечір кіно','Увімкнути фільм',420],
    ['03-cook.jpg','Готуємо разом','Передати ложку',600],
    ['04-paint.jpg','Час малювати','Додати колір',780],
    ['05-game.jpg','Настільна гра','Зробити хід',820],
    ['06-tea.jpg','Чай біля вікна','Чокнутися чашками',2300],
  ]
  if(process.env.REVIEW_TEA_FIRST)stages.unshift(stages.pop())
  for(const [file,title,action,delay] of stages){
    await click(button('Разом'))
    await click(page.getByRole('button',{name:new RegExp(title)}))
    await capture(file,title,delay)
    await click(button(action))
    await click(button('Повернутися до кімнати'))
  }
  if(errors.length)throw Error(errors.join('\n'))
  await writeFile(out+'/results.json',JSON.stringify({viewport:[390,844],browser:'Chromium · iPhone 13 viewport emulation',shots,errors},null,2)+'\n')
} finally { await browser.close();server?.kill() }
