import {chromium,webkit,devices,expect} from '@playwright/test'
import sharp from 'sharp'
import {mkdir,writeFile} from 'node:fs/promises'
import path from 'node:path'

const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/'
const out=process.env.REVIEW_OUT||'status/review/v26'
const useWebkit=process.env.REVIEW_WEBKIT==='1'
const se=process.env.REVIEW_SE==='1'
const selectedKind=process.env.REVIEW_KIND
const selectedFrame=process.env.REVIEW_FRAME
const perfOnly=se&&process.env.REVIEW_PERF_ONLY==='1'
const browser=useWebkit?await webkit.launch({executablePath:process.env.WEBKIT_BIN||undefined}):
  await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']})
const dims=se?{width:375,height:667}:{width:390,height:844}
const profile={...devices[se?'iPhone SE':'iPhone 13'], locale:'uk-UA', viewport:dims,deviceScaleFactor:1,serviceWorkers:'block'}
const audit={browser:useWebkit?'Playwright WebKit':'Playwright Chromium',viewport:Object.values(dims),scenes:[]}
try{
  await mkdir(out,{recursive:true})
  for(const kind of ['woman','man'].filter(k=>!selectedKind||k===selectedKind)){
    const male=kind==='man', page=await browser.newPage(profile)
    const files=new Map(),reads=[],errors=[]
    page.on('response',resp=>{
      const f=new URL(resp.url()).pathname
      if(/\/models\/.*\.(glb|png|webp|json)$/.test(f)&&!f.endsWith('/manifest.json')){
        if(!resp.ok())errors.push(resp.status()+' '+f)
        else reads.push(resp.body().then(b=>files.set(f.split('/').at(-1),b.length)).catch(e=>errors.push(String(e))))
      }
    })
    page.on('pageerror',e=>errors.push(String(e)))
    page.on('console',m=>{if(/warning|error/.test(m.type())&&/THREE|shader|WebGL/i.test(m.text()))errors.push(m.text())})
    await page.addInitScript(a=>{
      localStorage.setItem('tykho:age','true')
      localStorage.setItem('tykho:tutorialSeen','true')
      localStorage.setItem('tykho:preferences',JSON.stringify({language:'uk'}))
      localStorage.setItem('tykho:avatar',JSON.stringify(a))
    },{name:male?'Марко':'Міра',gender:male?'male':'female',skin:'#bd8366',hair:male?'crop':'bob',hairColor:male?'#422921':'#56311f',
      outfit:'home',clothes:male?'#718982':'#bd7962',beard:'stubble'})
    await page.goto(url)
    const scene=page.locator('.call-canvas[data-scene-ready=true]'),canvas=scene.locator('canvas')
    try{await expect(canvas).toBeVisible({timeout:23000})}catch(e){
      console.error(errors,await page.locator('body').innerText());throw e
    }
    const frames=[]
    const pose=async (detail={})=>{
      await page.evaluate(detail=>window.dispatchEvent(new CustomEvent('tykho:call-review',{detail})),detail)
      await expect(canvas).toHaveAttribute('data-call-speaking',String(Boolean(detail.talking)),{timeout:15000})
      if(detail.mouth)await expect(canvas).toHaveAttribute('data-call-viseme',detail.mouth,{timeout:15000})
      await expect(canvas).toHaveAttribute('data-call-visemes','active',{timeout:15000})
      await expect(canvas).toHaveAttribute('data-call-motion','call_'+(detail.beat||(detail.talking?'speak':'listen')),{timeout:15000})
      await page.waitForTimeout(320)
    }
    const lamp=async value=>{
      await page.getByRole('combobox',{name:'Освітлення дзвінка'}).first().selectOption(value)
      await expect(scene).toHaveAttribute('data-call-light',value)
      await page.waitForTimeout(140)
    }
    const take=async (name)=>{
      const buf=await page.screenshot({type:'png',animations:'disabled',scale:'css'})
      const {width,height}=await sharp(buf).metadata()
      expect([width,height]).toEqual([390,844])
      await sharp(buf).jpeg({quality:89,mozjpeg:true}).toFile(path.join(out,name))
      frames.push({name,viseme:await canvas.getAttribute('data-call-viseme'),motion:await canvas.getAttribute('data-call-motion')})
    }
    await expect(canvas).toHaveAttribute('data-call-motion','call_listen',{timeout:35000})
    await lamp('evening')
    if(!perfOnly&&!selectedFrame){
    const callDialog=page.getByRole('dialog')
    await page.getByRole('button',{name:'Поговорити'}).click()
    await expect(canvas).toHaveAttribute('data-call-motion','call_hello')
    await expect(canvas).toHaveAttribute('data-call-motion','call_listen',{timeout:10000})
    const composer=page.getByRole('textbox',{name:'Повідомлення'})
    await composer.fill('Розповідаю трохи')
    await expect(canvas).toHaveAttribute('data-call-motion','call_nod')
    await expect(canvas).toHaveAttribute('data-call-motion','call_listen',{timeout:10000})
    await composer.fill('Справді?!')
    await expect(canvas).toHaveAttribute('data-call-motion','call_surprise')
    await expect(canvas).toHaveAttribute('data-call-motion','call_listen',{timeout:10000})
    await composer.fill('')
    await page.getByRole('button',{name:'Завершити дзвінок'}).click()
    await expect(canvas).toHaveAttribute('data-call-motion','call_bye')
    await expect(callDialog).toBeHidden({timeout:12000})
    }
    if(!se){
      await page.getByRole('button',{name:'Поговорити'}).click()
      if(!selectedFrame)await expect(canvas).toHaveAttribute('data-call-motion','call_listen',{timeout:10000})
      for(const [name,beat,phase] of [
        ['hello','hello',.41],['listen-nod','nod',.205],['listen-mhm','mhm',.31],
        ['listen-surprise','surprise',.23],['thinking','think',.47],
        ['cheek','cheek',.43],['bye','bye',.43],['hair','hair',.46],
      ]){
        if(selectedFrame&&name!==selectedFrame)continue
        await pose({beat,phase});await take(kind+'-'+name+'.jpg')
      }
    }
    const samples=[]
    if(se){
      await page.getByRole('button',{name:'Поговорити'}).click()
      await expect(canvas).toHaveAttribute('data-call-motion','call_listen',{timeout:10000})
      await pose({})
      await expect(canvas).toHaveAttribute('data-call-fps',/\d+\.\d+/,{timeout:30000})
      await page.waitForTimeout(6500)
      for(let i=0;i<8;i++){
        samples.push(await canvas.evaluate(c=>({
          fps:Number(c.dataset.callFps),dpr:Number(c.dataset.callDpr),
          msaa:Number(c.dataset.callSamples),triangles:Number(c.dataset.callTriangles)
        })))
        await page.waitForTimeout(1100)
      }
    }
    await Promise.all(reads)
    expect(errors).toEqual([])
    expect(files.has('room.glb')).toBe(false)
    expect(files.has('call-room-v26.webp')).toBe(true)
    expect(files.has('call-grain-v26.webp')).toBe(true)
    expect(files.has('call-surface-'+kind+'-v25.json')).toBe(true)
    expect(files.has('call-surface-'+(male?'woman':'man')+'-v25.json')).toBe(false)
    expect(files.has('call-brow-fibres-v25.png')).toBe(male)
    const bytes=[...files.values()].reduce((a,b)=>a+b,0)
    expect(bytes).toBeLessThanOrEqual(4_000_000)
    audit.scenes.push({kind,bytes,files:Object.fromEntries(files),frames,samples,errors})
    console.log(kind,bytes,samples.map(s=>s.fps))
    await page.close()
  }
  await writeFile(path.join(out,(se?'performance':'review')+(selectedKind?'-'+selectedKind:'')+(selectedFrame?'-'+selectedFrame:'')+'.json'),JSON.stringify(audit,null,2)+'\n')
}finally{await browser.close()}
