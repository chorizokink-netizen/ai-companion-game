import {chromium, devices, expect} from '@playwright/test'
import {mkdir, writeFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
const url = process.env.REVIEW_URL || 'http://127.0.0.1:4173/ai-companion-game/'
const out = process.env.REVIEW_OUT || 'status/review/v5'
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
  page.on('console',message=>{
    if(message.type()==='error'&&/WebGL|shader|THREE/i.test(message.text()))errors.push(message.text())
  })
  page.on('response',res=>{if(res.status()>=400 && res.url().startsWith(url) && /\/models\//.test(res.url()))errors.push(res.status()+' '+res.url())})
  const button = name => page.getByRole('button',{name,exact:true})
  const click=async locator=>{await expect(locator).toBeVisible();await locator.click({force:true})}
  for(let i=0;i<60;i++){
    try { if((await fetch(url)).ok)break }catch{}
    await new Promise(resolve=>setTimeout(resolve,200))
  }
  await page.goto(url)
  await click(button('Мені є 18'))

  const shots=[]
  async function capture(file,name,delay=330){
    await expect(page.getByRole('heading',{name,exact:true})).toBeVisible()
    const canvas=page.locator('.companion-canvas[data-scene-ready="true"] canvas')
    await expect(canvas).toBeVisible({timeout:30000})
    const box=await canvas.boundingBox()
    if(!box||box.width<260||box.height<290)throw Error('Missing 3D viewport: '+name)
    if(await page.evaluate(()=>innerWidth!==390||innerHeight!==844||document.documentElement.scrollWidth>innerWidth))throw Error('Invalid portrait layout')
    await page.waitForTimeout(delay)
    let data
    for(let attempt=0;attempt<6;attempt++){
      await page.evaluate(()=>window.freezeReviewFrame())
      try {
        ;({data}=await cdp.send('Page.captureScreenshot',{format:'jpeg',quality:94,captureBeyondViewport:false}))
      }finally{await page.evaluate(()=>window.resumeReviewFrame())}
      const drawn=await page.evaluate(async ({data,box})=>{
        const blob=await (await fetch('data:image/jpeg;base64,'+data)).blob()
        const frame=await createImageBitmap(blob)
        const buf=new OffscreenCanvas(48,64), ctx=buf.getContext('2d')
        ctx.drawImage(frame,box.x+box.width*.15,box.y+box.height*.16,box.width*.70,box.height*.72,0,0,48,64)
        const pixels=ctx.getImageData(0,0,48,64).data
        const colors=new Set()
        for(let i=0;i<pixels.length;i+=4)colors.add((pixels[i]>>4)*256+(pixels[i+1]>>4)*16+(pixels[i+2]>>4))
        frame.close()
        return colors.size>24
      },{data,box})
      if(drawn)break
      if(attempt===5)throw Error('No visible 3D content: '+name)
      await page.waitForTimeout(420)
    }
    await writeFile(out+'/'+file,Buffer.from(data,'base64'))
    shots.push(file)
    console.log('Captured',file)
  }
  await click(button('Великий план обличчя'))
  await expect(button('Великий план обличчя')).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('.companion-canvas')).toHaveAttribute('data-portrait-light','room')
  const names={woman:['crop','sweep','bob','tied'],man:['crop','side-part','textured','brushed-back']}
  const choices={woman:['Коротка','Набік','Каре','Зібрана'],man:['Кроп','Проділ','Текстурна','Зачіс назад']}
  const genders=process.env.REVIEW_GENDER?[process.env.REVIEW_GENDER]:['woman','man']
  for(const gender of genders){
    await click(button('01 · Персонаж'))
    await click(button(gender==='man'?'Чоловік':'Жінка'))
    await click(button('Обрати стиль'))
    for(let i=0;i<names[gender].length;i++){
      const choice=button(choices[gender][i])
      await click(choice)
      await expect(choice).toHaveAttribute('aria-pressed','true')
      await expect(button('Великий план обличчя')).toHaveAttribute('aria-pressed','true',{timeout:30000})
      await capture(gender+'-'+names[gender][i]+'.jpg','Твій компаньйон',850)
    }
  }
  if(!process.env.REVIEW_GENDER){
    await click(button('Великий план обличчя'))
    await expect(button('Великий план обличчя')).toHaveAttribute('aria-pressed','false')
    await click(button('01 · Персонаж'))
    await click(button('Жінка'))
    await click(button('Обрати стиль'))
    await click(button('Каре'))
    await click(button('Увійти до кімнати'))
    await capture('room.jpg','Міра вдома',900)
  }
  if(errors.length)throw Error(errors.join('\n'))
  await writeFile(out+'/results.json',JSON.stringify({viewport:[390,844],browser:'Chromium · iPhone 13 viewport emulation',portraitLighting:'same room lights and lightmap as the standing scene',shots,errors},null,2)+'\n')
} finally { await browser.close();server?.kill() }
