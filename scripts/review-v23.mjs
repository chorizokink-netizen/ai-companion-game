import {chromium,devices,expect} from '@playwright/test'
import {mkdir,writeFile} from 'node:fs/promises'
import path from 'node:path'

const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/'
const out=process.env.REVIEW_OUT||'status/review/v23'
const profile={...devices['iPhone 13'], locale:'uk-UA', viewport:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:'block'}
const browser=await chromium.launch({args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']})
const audit=[]
try{
  await mkdir(out,{recursive:true})
  for(const [focus,phase] of [['sleep-top','.45'],['sleep-side','.45']]){
    const page=await browser.newPage(profile);const requests=[],errors=[]
    page.on('request',req=>{const f=new URL(req.url()).pathname;if(f.includes('/pets/'))requests.push(path.basename(f))})
    page.on('pageerror',e=>errors.push(String(e)))
    await page.addInitScript(()=>{
      localStorage.setItem('tykho:age','true')
      localStorage.setItem('tykho:tutorialSeen','true')
      localStorage.setItem('tykho:preferences',JSON.stringify({language:'uk'}))
      localStorage.setItem('tykho:avatar',JSON.stringify({name:'Міра',gender:'female',skin:'#bd8366',hair:'bob',hairColor:'#56311f',outfit:'home',clothes:'#bd7962'}))
    })
    await page.goto(url+'?'+new URLSearchParams({'pet-focus':focus,'pet-phase':phase}))
    const canvas=page.locator('.companion-canvas[data-scene-ready=true] canvas')
    await expect(canvas).toBeVisible({timeout:45000})
    const button=name=>page.getByRole('button',{name,exact:true})
    expect(requests).toEqual([])
    await button('Кіт').click();await button('Сірий таббі').click()
    await expect(canvas).toHaveAttribute('data-pet-coat','gray',{timeout:35000})
    await button('Кіт').click();await button('Спить на лежанці').click()
    await expect(canvas).toHaveAttribute('data-pet-clip','cat_sleep',{timeout:35000})
    await expect(canvas).toHaveAttribute('data-pet-eyes-closed',/^(1\.000|0\.9[89][0-9])$/)
    await page.waitForTimeout(330)
    await page.screenshot({path:path.join(out,'cat-'+focus+'.jpg'),type:'jpeg',quality:94,animations:'disabled',scale:'css'})
    audit.push({focus,frame:await canvas.evaluate(e=>({...e.dataset})),requests})
    expect(requests).toHaveLength(1);expect(errors).toEqual([])
    await page.close()
  }
  await writeFile(path.join(out,'audit.json'),JSON.stringify(audit,null,2)+'\n')
}finally{await browser.close()}
