/*
 * Real typed submit -> decoded, displayed selfie tile in the actual game
 * opt-in iframe. A separate native clock never inherits the approved test
 * offset used solely to allow the next UI request past the cooldown.
 */
import http from 'node:http';
import path from 'node:path';
import {createReadStream} from 'node:fs';
import {readFile,mkdir,stat,writeFile,appendFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const {chromium,webkit,devices}=await import(process.env.SELFIE_PLAYWRIGHT_MODULE
  ?pathToFileURL(path.resolve(process.env.SELFIE_PLAYWRIGHT_MODULE)).href:'@playwright/test');

const prefix='/ai-companion-game/';
const root=path.resolve(process.env.SELFIE_DIST??'dist');
const output=path.resolve(process.env.SELFIE_OUTPUT??'artifacts/selfie-continuity');
const proof=JSON.parse(await readFile(process.env.SELFIE_PROOF_PATH??'assets-src/neural-video/selfies-v5/checks.json','utf8'));
const allIds=Object.keys(proof.looks);
const selectedIds=process.env.SELFIE_PORTRAITS?.split(',')??allIds;
const profiles=process.env.SELFIE_PROFILES?.split(',')??['iPhone 13','iPhone SE'];
const sizes={'iPhone 13':{width:390,height:844},'iPhone SE':{width:320,height:568}};
const turns=Number(process.env.SELFIE_TURNS??40);
const parallel=Number(process.env.SELFIE_PARALLEL??2);
const engine=process.env.SELFIE_ENGINE??'webkit';
const live=process.env.SELFIE_URL;
const hash=body=>createHash('sha256').update(body).digest('hex');
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css',
  '.json':'application/json','.webp':'image/webp','.jpeg':'image/jpeg','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml',
  '.glb':'model/gltf-binary','.mp4':'video/mp4','.m4a':'audio/mp4','.wav':'audio/wav','.wasm':'application/wasm',
  '.onnx':'application/octet-stream','.webmanifest':'application/manifest+json'};
if(!['chromium','webkit'].includes(engine)||!selectedIds.every(x=>allIds.includes(x))||!profiles.every(x=>devices[x]&&sizes[x])||
  !Number.isInteger(turns)||turns<1||turns>100||!Number.isInteger(parallel)||parallel<1||parallel>5)throw Error('Invalid benchmark options');
await mkdir(output,{recursive:true});
const rowsFile=path.join(output,engine+'-turns.ndjson');
await writeFile(rowsFile,'');
const server=http.createServer(async(req,res)=>{
  const uri=new URL(req.url,'http://127.0.0.1');
  const name=uri.pathname.slice(prefix.length)+(uri.pathname.endsWith('/')?'index.html':'');
  if(!uri.pathname.startsWith(prefix)||name.includes('..'))return res.writeHead(404).end();
  try{
    const filename=path.join(root,name),info=await stat(filename),mime=types[path.extname(name)]??'application/octet-stream';
    res.writeHead(200,{'content-type':mime,'content-length':info.size,'cache-control':mime==='image/jpeg'?'no-store':'no-cache'});
    createReadStream(filename).pipe(res);
  }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base=live??'http://127.0.0.1:'+server.address().port+prefix;
const previewSha=process.env.SELFIE_PREVIEW_SHA??hash(await readFile(path.join(root,'video-mode/preview.js')));
if(live&&!process.env.SELFIE_PREVIEW_SHA)throw Error('Exact OCI/CI artifact preview SHA is required for public Pages');
const browser=engine==='webkit'?await webkit.launch({
  executablePath:process.env.SELFIE_WEBKIT_EXECUTABLE||undefined
}):await chromium.launch({
  executablePath:process.env.SELFIE_CHROMIUM||undefined,
  args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
const plan=[
  {scene:'park',time:'day',phrase:'Покажи селфі з парку'},
  {scene:'library',time:'day',phrase:'Pokaż selfie w bibliotece'},
  {scene:'kitchen',time:'day',phrase:'Send a selfie in the kitchen'},
  {scene:'window',time:'day',phrase:'Скинь селфі біля вікна'},
  {scene:'office',time:'day',phrase:'Покажи селфі в офісі'},
  {scene:'gym',time:'day',phrase:'Pokaż selfie na siłowni'},
  {scene:'cafe',time:'day',phrase:'Send me a selfie in a café'},
  {scene:'street',time:'day',phrase:'Скинь селфі на вулиці'},
  {scene:'street',time:'dusk',phrase:'Покажи селфі на вечірній вулиці'},
  {scene:'office',time:'dusk',phrase:'Pokaż selfie w biurze'},
  {scene:'gym',time:'dusk',phrase:'Send a selfie at the gym'},
  {scene:'park',time:'dusk',phrase:'Скинь селфі з парку'},
  {scene:'window',time:'dusk',phrase:'Pokaż selfie przy oknie'},
  {scene:'library',time:'dusk',phrase:'Send a selfie in the library'},
  {scene:'cafe',time:'dusk',phrase:'Покажи селфі в кафе'},
  {scene:'kitchen',time:'dusk',phrase:'Pokaż selfie w kuchni'},
  {scene:'office',time:'day',phrase:'Send a selfie in the office in daylight'},
  {scene:'street',time:'day',phrase:'Покажи селфі на вулиці, не ввечері'},
  {scene:'park',time:'day',phrase:'Pokaż selfie w parku, nie na ulicy'},
  {scene:'cafe',time:'day',phrase:'Send a selfie at the café, not in the gym'},
];
const check=(condition,message)=>{if(!condition)throw Error(message);};
const results=[],fatal=[];
async function pass(device,id){
  const context=await browser.newContext({...devices[device],viewport:sizes[device],locale:'uk-UA'});
  const isMobile=devices[device].isMobile;
  check(isMobile,'expected mobile profile');
  const errors=[];
  try{
    await context.addInitScript(id=>{
      if(!location.pathname.endsWith('/video-mode/')){
        localStorage.setItem('tykho:age','true');
        localStorage.setItem('tykho:avatar',JSON.stringify({gender:id.startsWith('mira')?'female':'male'}));
        localStorage.setItem('tykho:call-video-v1',JSON.stringify({enabled:true,faces:{female:id.startsWith('mira')?id:'',male:id.startsWith('marko')?id:''}}));
        return;
      }
      Date.prototype.getHours=()=>12;
      const real=performance.now.bind(performance);
      let offset=0,index=0,active=null;
      window.advancePhotoCooldown=()=>{offset+=180_000;};
      Object.defineProperty(performance,'now',{value:()=>real()+offset});
      window.peekMeasures=[];
      document.addEventListener('submit',event=>{
        if(event.target.id!=='say'||!event.isTrusted)return;
        active={index:++index,start:real(),observed:false};
      },true);
      const observer=new MutationObserver(()=>{
        const row=active;
        if(!row||row.observed)return;
        const photo=document.querySelector('[data-call-photo-peek=selfie]:not([hidden]) img');
        if(!photo||photo===row.previous)return;
        row.previous=photo;
        const domAt=real();
        const paint=()=>{
          const decodedAt=real();
          requestAnimationFrame(()=>{
            const firstRafAt=real();
            requestAnimationFrame(()=>{
              const paintedAt=real();
              if(active!==row||row.observed||!photo.isConnected||!photo.complete||!photo.naturalWidth)return;
              const r=photo.getBoundingClientRect();
              const style=getComputedStyle(photo);
              if(!r.width||!r.height||r.right<=0||r.bottom<=0||r.left>=innerWidth||r.top>=innerHeight||
                style.display==='none'||style.visibility!=='visible')return;
              row.observed=true;
              window.peekMeasures.push({index:row.index,elapsed:paintedAt-row.start,domMs:domAt-row.start,
                decodedMs:decodedAt-row.start,firstRafMs:firstRafAt-row.start,w:photo.naturalWidth,h:photo.naturalHeight,
                source:photo.src,onScreen:true});
            });
          });
        };
        if(photo.complete&&photo.naturalWidth)paint();
        else photo.addEventListener('load',paint,{once:true});
      });
      observer.observe(document,{subtree:true,attributes:true,childList:true});
    },id);
    const page=await context.newPage();
    page.on('pageerror',error=>errors.push(String(error)));
    const scripts=page.waitForResponse(r=>new URL(r.url()).pathname===prefix+'video-mode/preview.js',{timeout:45000});
    scripts.catch(()=>{});
    await page.goto(new URL('?video=1&call-review=1',base).href,{waitUntil:'domcontentloaded',timeout:45000});
    const preview=await scripts;
    check(preview.ok()&&hash(await preview.body())===previewSha,'unexpected executable bytes');
    const frame=page.frameLocator('iframe[data-call-video-frame]'),call=frame.locator('#call');
    await frame.getByRole('button',{name:'Відповісти'}).tap({timeout:30000});
    await frame.locator('#call[data-first-frame][data-audio=idle]').waitFor({timeout:45000});
    check(await call.getAttribute('data-portrait')===id,'incorrect live portrait');
    await frame.locator('#call[data-voice-cache=ready]').waitFor({timeout:45000}).catch(()=>{});
    for(let i=0;i<turns;i++){
      const target=plan[i%plan.length];
      const filename='selfies-v5/'+id+'/'+target.time+'-'+target.scene+'.jpg';
      const expected=proof.files[filename];
      const localCold=!live&&i%plan.length===0;
      const offline=i%plan.length===14;
      const row={device,id,engine,turn:i+1,source:live?'public Pages':'full local production build',target:filename,
        treatment:offline?'warmed offline':localCold?'miss: no HTTP JPEG cache, deleted CacheStorage URL':'regular online',
        bytes:expected.bytes};
      if(i)await call.evaluate(()=>window.advancePhotoCooldown());
      if(localCold){
        await call.evaluate(async(_,name)=>{
          const url=new URL(name,document.baseURI);
          for(const k of await caches.keys())await (await caches.open(k)).delete(url);
          if(await caches.match(url))throw Error('JPEG remained cached');
        },filename);
      }
      if(offline){
        const expiry=Date.now()+15000;
        while(!await call.evaluate((_,name)=>caches.match(new URL(name,document.baseURI)).then(r=>r?.ok===true),filename)){
          if(Date.now()>expiry)throw Error('Offline sample was not prewarmed');
          await page.waitForTimeout(80);
        }
        await context.setOffline(true);
      }
      try{
        // The three-second toolbar auto-hide is unrelated to request
        // latency. Prepare the real composer without racing that timer
        // under a loaded emulator. Enter still triggers native form submit.
        const ready=await call.evaluate(()=>{
          const say=document.querySelector('#say'), controls=document.querySelector('#controls');
          if(say.hidden){
            if(controls.hidden)document.querySelector('#surface').click();
            if(controls.hidden)return false;
            controls.querySelector('#text').click();
          }
          return !say.hidden&&document.activeElement===say.querySelector('input');
        });
        check(ready,'actual game composer did not open');
        const textbox=frame.getByRole('textbox',{name:'Твоя репліка'});
        await textbox.fill(target.phrase);
        await textbox.press('Enter',{timeout:15000});
        const pic=frame.locator('[data-call-photo-peek=selfie]:not([hidden]) img');
        await pic.waitFor({timeout:8000});
        const deadline=Date.now()+10000;
        let found;
        while(!found){
          found=await call.evaluate((_,index)=>window.peekMeasures.find(r=>r.index===index),i+1);
          if(!found&&Date.now()>deadline)throw Error('real submit did not paint a selfie tile');
          if(!found)await page.waitForTimeout(25);
        }
        const actual=await call.evaluate(async(_,src)=>{
          const blob=await fetch(src).then(r=>r.arrayBuffer());
          const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',blob))].map(v=>v.toString(16).padStart(2,'0')).join('');
          return {digest,length:blob.byteLength,offline:!navigator.onLine};
        },found.source);
        row.ms=Number(found.elapsed.toFixed(2));
        row.insertedMs=Number(found.domMs.toFixed(2));
        row.decodedMs=Number(found.decodedMs.toFixed(2));
        row.firstPaintMs=Number(found.firstRafMs.toFixed(2));
        row.sha256=actual.digest;
        row.dimensions=[found.w,found.h];
        row.pass=actual.digest===expected.sha256&&actual.length===expected.bytes&&actual.offline===offline&&found.w===480&&found.h===640;
        if(!row.pass)row.error='wrong visible JPEG bytes, dimensions or connection state';
      }catch(e){row.error=String(e);row.pass=false;}
      finally{if(offline)await context.setOffline(false);}
      results.push(row);await appendFile(rowsFile,JSON.stringify(row)+'\n');
      console.log([device,id,i+1,row.ms,row.pass].join('\t'));
      if(!row.pass)break;
      // Let the acknowledgement genuinely finish; its audio duration is
      // not part of the photograph metric, and no response is stubbed.
      await frame.locator('#caption').filter({hasText:'Ось'}).waitFor({timeout:35000});
      await frame.locator('#say button[type=submit]:enabled').waitFor({state:'attached',timeout:35000});
      await frame.locator('#call[data-audio=idle]').waitFor({timeout:35000});
      await call.evaluate(()=>document.querySelector('[data-call-photo-peek] button')?.click());
      await call.evaluate(()=>document.querySelector('dialog[open].preview-photo-dialog button[aria-label="Закрити фото"]')?.click());
    }
    check(!errors.length,'browser JavaScript errors '+errors.join('; '));
  }finally{await context.close();}
}
const pending=selectedIds.flatMap(id=>profiles.map(device=>[device,id]));
const p=(arr,q)=>arr.length?arr.toSorted((a,b)=>a-b)[Math.ceil(arr.length*q)-1]:null;
try{
  await Promise.all(Array.from({length:Math.min(parallel,pending.length)},async()=>{
    while(pending.length){
      const [device,id]=pending.shift();
      try{await pass(device,id);}catch(e){fatal.push({device,id,error:String(e)});console.error(device,id,e);}
    }
  }));
}finally{await browser.close();server.close();}
const table=profiles.flatMap(device=>selectedIds.map(id=>{
  const matches=results.filter(row=>row.device===device&&row.id===id);
  const values=matches.filter(row=>row.pass).map(row=>row.ms);
  return {device,portrait:id,expected:turns,pass:values.length,p50:p(values,.5),p95:p(values,.95),max:p(values,1),
    within3Seconds:values.filter(v=>v<=3000).length};
}));
const digest={startedAtRequest:true,request:'real trusted keyboard submit in the active call; toolbar preparation is outside the measurement',physicalDevice:false,profileUserAgents:Object.fromEntries(profiles.map(x=>[x,devices[x].userAgent])),
  viewportProfiles:sizes,concurrentCallContexts:parallel,engine,browser:browser.version(),previewSha,reportedNetwork:live?'public HTTPS; no throttling':'localhost full prod build; no throttling',
  expected:profiles.length*selectedIds.length*turns,table,fatal};
await writeFile(path.join(output,engine+'-summary.json'),JSON.stringify(digest,null,2)+'\n');
console.log(JSON.stringify(digest,null,2));
if(fatal.length||table.some(x=>x.pass!==x.expected||x.p95===null||x.p95>3000))process.exitCode=1;
