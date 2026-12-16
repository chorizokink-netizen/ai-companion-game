import {chromium,webkit,devices,expect} from '@playwright/test'
import sharp from 'sharp'
import {mkdir,writeFile} from 'node:fs/promises'
import path from 'node:path'

const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/'
const out=process.env.REVIEW_OUT||'status/review/v24'
const wpe=process.env.REVIEW_WEBKIT==='1'
const browser=wpe?await webkit.launch({executablePath:process.env.WEBKIT_BIN||undefined}):
  await chromium.launch({args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']})
const dims=process.env.REVIEW_SE==='1'?{width:375,height:667}:{width:390,height:844}
const profile={...devices[process.env.REVIEW_SE==='1'?'iPhone SE':'iPhone 13'], locale:'uk-UA', viewport:dims,deviceScaleFactor:1,serviceWorkers:'block'}
const audit={browser:wpe?'Playwright WebKit':'Playwright Chromium',viewport:Object.values(dims),scenes:[]}
const run=(process.env.ONLY??'light,visemes,motion,live').split(',')
const phases={listen:[.13,.345,.73],speak:[.21,.318,.74]}
const shapes=['A','E','I','O','U','MBP','FV','Rest']
const words=['A','E','I','O','U','M / B / P','F / V','Тиша']
const outfits=process.env.CALL_OUTFIT??'home'

async function open(gender){
  const male=gender==='male',page=await browser.newPage(profile)
  const files=[],errors=[],bytes=new Map(),reads=[]
  page.on('request',req=>{
    const f=new URL(req.url()).pathname
    if(f.includes('/models/')&&(f.endsWith('.glb')||f.endsWith('.webp')))files.push(f.split('/').at(-1))
  })
  page.on('response',resp=>{
    const f=new URL(resp.url()).pathname
    if(f.includes('/models/')&&(f.endsWith('.glb')||f.endsWith('.webp'))){
      if(!resp.ok())errors.push(resp.status()+' '+f)
      else reads.push(resp.body().then(b=>bytes.set(f.split('/').at(-1),b.length)).catch(e=>errors.push(String(e))))
    }
  })
  page.on('pageerror',err=>errors.push(String(err)))
  page.on('console',m=>{if(/warning|error/.test(m.type())&&/THREE|shader|WebGL/i.test(m.text()))errors.push(m.text())})
  await page.addInitScript(a=>{
    localStorage.setItem('tykho:age','true')
    localStorage.setItem('tykho:tutorialSeen','true')
    localStorage.setItem('tykho:preferences',JSON.stringify({language:'uk'}))
    localStorage.setItem('tykho:avatar',JSON.stringify(a))
  },{name:male?'Марко':'Міра',gender,skin:'#bd8366',hair:male?'crop':'bob',hairColor:male?'#422921':'#56311f',
    outfit:outfits,clothes:male?'#718982':'#bd7962',beard:'stubble'})
  await page.goto(url)
  const scene=page.locator('.call-canvas[data-scene-ready=true]'),canvas=scene.locator('canvas')
  await expect(canvas).toBeVisible({timeout:45000})
  const pose=async(p)=>{
    await page.evaluate(detail=>window.dispatchEvent(new CustomEvent('tykho:call-review',{detail})),p)
    await expect(canvas).toHaveAttribute('data-call-speaking',String(p.talking===true))
    if(p.mouth){
      await expect(canvas).toHaveAttribute('data-call-visemes','active',{timeout:25000})
      await expect(canvas).toHaveAttribute('data-call-viseme',p.mouth)
    }
    await expect(canvas).toHaveAttribute('data-call-motion',p.talking?'call_speak':'call_listen',{timeout:25000})
    await page.waitForTimeout(200)
  }
  const lamp=async(value)=>{
    await page.getByRole('combobox',{name:'Освітлення дзвінка'}).first().selectOption(value)
    await expect(scene).toHaveAttribute('data-call-light',value)
    await page.waitForTimeout(220)
  }
  const save=async name=>{
    await page.screenshot({path:path.join(out,name),type:'jpeg',quality:94,animations:'disabled',scale:'css'})
    return {name,data:await canvas.evaluate(node=>({...node.dataset}))}
  }
  const verify=async()=>{
    await Promise.all(reads)
    expect(errors).toEqual([])
    expect(files).not.toContain('room.glb')
    expect(files).not.toContain('cat-v22.glb')
    expect(files).toContain('call-face-'+(male?'man':'woman')+'-v24.webp')
    expect(files).not.toContain('call-face-'+(male?'woman':'man')+'-v24.webp')
    const total=[...bytes.values()].reduce((a,b)=>a+b,0)
    expect(total).toBeLessThanOrEqual(4000000)
    return {files,bytes:Object.fromEntries(bytes),total,errors}
  }
  return {page,scene,canvas,pose,lamp,save,verify}
}
const caption=(x,y,text,size,fill='#eee5d7')=>'<text x="'+x+'" y="'+y+'" font-family="DejaVu Sans" font-size="'+size+'" fill="'+fill+'">'+text+'</text>'
async function mouthSheet(v,kind){
  const composites=[],data=[]
  let svg='<rect width="390" height="844" fill="#222523"/>'+
    caption(14,32,'ТИХО ВДОМА · ПЕРЕВІРКА V24',11,'#e1ba91')+
    caption(14,63,kind==='man'?'Віземи · чоловік':'Віземи · жінка',24)
  for(const [i,name] of shapes.entries()){
    await v.pose({mouth:name,phase:.16,talking:false,detail:'mouth'})
    const frame=await v.scene.screenshot({type:'png',animations:'disabled'})
    const {width:w,height:h}=await sharp(frame).metadata()
    const cut={left:Math.round(w*.15),top:Math.round(h*.343),width:Math.round(w*.70),height:Math.round(h*.48)}
    const input=await sharp(frame).extract(cut).resize(175,153,{fit:'cover',position:'centre'}).toBuffer()
    const x=14+(i%2)*187,y=82+Math.floor(i/2)*181
    composites.push({input,left:x,top:y})
    svg+='<rect x="'+(x-1)+'" y="'+(y-1)+'" width="177" height="174" rx="3" fill="#343a33" stroke="#7e6d54"/>'+caption(x+8,y+168,words[i],12)
    data.push({name,weights:await v.canvas.getAttribute('data-call-mouth-weights')})
  }
  svg+=caption(14,825,'НАЛАШТОВАНИЙ СТАН · 390 × 844',10,'#e1ba91')
  const file='visemes-'+kind+'.jpg'
  await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="390" height="844">'+svg+'</svg>'))
    .composite(composites).jpeg({quality:94,mozjpeg:true}).toFile(path.join(out,file))
  return {file,data}
}
try{
  await mkdir(out,{recursive:true})
  const genders=process.env.GENER?process.env.GENER.split(','):['female','male']
  for(const gender of genders){
    const v=await open(gender),kind=gender==='male'?'man':'woman',shots=[]
    console.log('call ready:',kind)
    if(run.includes('light')){
      await v.pose({phase:.13})
      for(const light of ['day','evening','night']){
        await v.lamp(light);shots.push(await v.save(kind+'-'+light+'.jpg'))
      }
    }
    if(run.includes('visemes')){
      await v.lamp('day')
      shots.push(await mouthSheet(v,kind))
    }
    if(run.includes('motion')){
      await v.lamp('evening')
      if(gender==='female')for(const [i,p] of phases.listen.entries()){
        await v.pose({phase:p})
        shots.push(await v.save('listen-'+(i+1)+'.jpg'))
      }
      if(gender==='male')for(const [i,p] of phases.speak.entries()){
        await v.pose({phase:p,talking:true,mouth:['A','E','O'][i],emotion:['joy','thought','surprise'][i]})
        shots.push(await v.save('speak-'+(i+1)+'.jpg'))
      }
    }
    if(run.includes('live')){
      await v.pose({})
      await expect(v.canvas).toHaveAttribute('data-call-fps',/\d+\.\d+/,{timeout:15000})
      if(process.env.REVIEW_SE==='1')await v.page.waitForTimeout(10000)
      const fps=await v.canvas.getAttribute('data-call-fps')
      audit.scenes.push({kind,fps,triangles:await v.canvas.getAttribute('data-call-triangles')})
      if(process.env.CALL_CHAT_TEST==='1'){
        await v.page.getByRole('button',{name:'Чат',exact:true}).click()
        await expect(v.scene).toBeVisible()
        await v.page.getByRole('textbox',{name:'Повідомлення'}).fill('Привіт! Мене звати Олена.')
        await v.page.getByRole('button',{name:'Надіслати',exact:true}).click()
        await expect(v.page.locator('.message-row.assistant .bubble').last()).toContainText('Олена')
        await expect(v.canvas).toHaveAttribute('data-call-speaking','true')
        const measured=await v.canvas.evaluate(el=>new Promise(resolve=>{
          const values=new Set(),start=performance.now()
          const read=()=>{values.add(el.dataset.callViseme);if(performance.now()-start>950)resolve([...values]);else requestAnimationFrame(read)}
          read()
        }))
        expect(measured.filter(x=>x!=='Rest').length).toBeGreaterThan(1)
        audit.scenes.push({kind,liveTextVisemes:measured,composerKeepsCall:true})
      }
    }
    audit.scenes.push({kind,shots,loading:await v.verify()})
    await v.page.close()
  }
  await writeFile(path.join(out,'audit.json'),JSON.stringify(audit,null,2)+'\n')
}finally{await browser.close()}
