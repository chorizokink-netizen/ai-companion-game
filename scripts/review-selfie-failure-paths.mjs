/** Companion to the unmodified timing run, never mix injected-failure timings
 * with the latency table. Actual app, exact output JPEG bytes. */
import http from 'node:http';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile,mkdir,stat,writeFile} from 'node:fs/promises';
const {chromium,webkit,devices}=await import(process.env.SELFIE_PLAYWRIGHT_MODULE
  ?pathToFileURL(path.resolve(process.env.SELFIE_PLAYWRIGHT_MODULE)).href:'@playwright/test');

const root=path.resolve(process.env.SELFIE_DIST??'dist');
const output=path.resolve(process.env.SELFIE_OUTPUT??'artifacts/selfie-failure-paths');
const proof=JSON.parse(await readFile('assets-src/neural-video/selfies-v5/checks.json','utf8'));
const sha=body=>createHash('sha256').update(body).digest('hex');
const bundleSha=sha(await readFile(path.join(root,'video-mode/preview.js')));
const mime={html:'text/html',js:'application/javascript',mjs:'application/javascript',json:'application/json',css:'text/css',
  jpg:'image/jpeg',webp:'image/webp',png:'image/png',svg:'image/svg+xml',mp4:'video/mp4',m4a:'audio/mp4',
  wav:'audio/wav',wasm:'application/wasm',glb:'model/gltf-binary',webmanifest:'application/manifest+json'};
const prefix='/ai-companion-game/';
const holds=new Map();
const server=http.createServer(async(req,res)=>{
  const uri=new URL(req.url,'http://127.0.0.1');
  if(!uri.pathname.startsWith(prefix)||uri.pathname.includes('..'))return res.writeHead(404).end();
  const rel=uri.pathname.slice(prefix.length)+(uri.pathname.endsWith('/')?'index.html':'');
  const file=path.join(root,rel);
  const gate=holds.get(rel);
  try{
    if(gate){gate.arrive(rel);await gate.release;}
    if(res.destroyed)return;
    const info=await stat(file);
    res.writeHead(200,{'content-type':mime[file.slice(file.lastIndexOf('.')+1)]??'application/octet-stream',
      'content-length':info.size,'cache-control':'no-store'});
    createReadStream(file).pipe(res);
  }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port+prefix;
const engine=process.env.SELFIE_ENGINE??'webkit';
const browser=engine==='chromium'?await chromium.launch({executablePath:process.env.SELFIE_CHROMIUM||undefined,
  args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']}):
  await webkit.launch({executablePath:process.env.SELFIE_WEBKIT_EXECUTABLE||undefined});
const result={engine,browser:browser.version(),bundleSha,physicalDevice:false,
  experiments:'cache quota rejection and delayed stale response are isolated fault injections; do not use as latency',rows:[]};
const expect=(ok,why)=>{if(!ok)throw Error(why);};
async function verify(device,id){
  const context=await browser.newContext({...devices[device],viewport:device==='iPhone SE'?{width:320,height:568}:{width:390,height:844},locale:'uk-UA'});
  await context.addInitScript(id=>{
    if(!location.pathname.endsWith('/video-mode/')){
      localStorage.setItem('tykho:age','true');
      localStorage.setItem('tykho:avatar',JSON.stringify({gender:id.startsWith('mira')?'female':'male'}));
      localStorage.setItem('tykho:call-video-v1',JSON.stringify({enabled:true,faces:{female:id.startsWith('mira')?id:'',male:id.startsWith('marko')?id:''}}));
      return;
    }
    Date.prototype.getHours=()=>12;
    const native=performance.now.bind(performance);let offset=0;
    Object.defineProperty(performance,'now',{value:()=>native()+offset});
    const oldPut=Cache.prototype.put,oldCreate=URL.createObjectURL,oldRevoke=URL.revokeObjectURL;
    const active=new Set(),created=[],revoked=[];
    let quotaPath=null,quotaErrors=0,nativeSubmits=0;
    URL.createObjectURL=function(value){
      const url=oldCreate.call(URL,value);
      if(value instanceof Blob&&value.type==='image/jpeg'){active.add(url);created.push(url);}
      return url;
    };
    URL.revokeObjectURL=function(url){
      if(active.delete(url))revoked.push(url);
      return oldRevoke.call(URL,url);
    };
    Cache.prototype.put=function(key,response){
      const url=String(key?.url??key);
      if(quotaPath&&url.endsWith(quotaPath)){
        quotaErrors++;
        return Promise.reject(new DOMException('Injected storage quota limit','QuotaExceededError'));
      }
      return oldPut.call(this,key,response);
    };
    document.addEventListener('submit',e=>{if(e.isTrusted&&e.target.id==='say')nativeSubmits++;},true);
    window.qa={advance(){offset+=180_000;},quota(name){quotaPath=name;},
      state(){return {active:[...active],created,revoked,quotaErrors,nativeSubmits};}};
  },id);
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  const iframe=page.frameLocator('iframe[data-call-video-frame]'),call=iframe.locator('#call');
  let signalRequest,allowBody;
  const requested=new Promise(resolve=>{signalRequest=resolve;});
  const release=new Promise(resolve=>{allowBody=resolve;});
  const stalled='selfies-v5/'+id+'/dusk-window.jpg';
  const suppressed='selfies-v5/'+id+'/dusk-gym.jpg';
  const quota='selfies-v5/'+id+'/dusk-street.jpg';
  const offlineFile='selfies-v5/'+id+'/dusk-office.jpg';
  let allowStale=false,otherForeground=false;
  // Delay the actual HTTP resource at the server, not a Playwright route:
  // WebKit's installed service worker can make routes miss real fetches.
  holds.set('video-mode/'+stalled,{arrive:signalRequest,release});
  const shaResp=page.waitForResponse(r=>new URL(r.url()).pathname===prefix+'video-mode/preview.js',{timeout:45000});
  shaResp.catch(()=>{});
  async function answer(){
    await iframe.getByRole('button',{name:'Відповісти'}).tap({timeout:30000});
    await iframe.locator('#call[data-first-frame][data-audio=idle]').waitFor({timeout:45000});
    expect(await call.getAttribute('data-portrait')===id,'wrong portrait');
    await iframe.locator('#call[data-voice-cache=ready]').waitFor({timeout:45000}).catch(()=>{});
  }
  async function say(phrase){
    await call.evaluate(()=>{
      window.qa.advance();
      if(document.querySelector('#say').hidden){
        if(document.querySelector('#controls').hidden)document.querySelector('#surface').click();
        document.querySelector('#text').click();
      }
    });
    const text=iframe.getByRole('textbox',{name:'Твоя репліка'});
    await text.fill(phrase); await text.press('Enter');
  }
  function cacheFile(file){
    return call.evaluate((_,file)=>caches.match(new URL(file,document.baseURI)).then(r=>r?.ok===true),file);
  }
  async function exact(file,viewer=false){
    const pic=viewer?iframe.locator('dialog[open].preview-photo-dialog img'):iframe.locator('[data-call-photo-peek=selfie] img');
    await pic.waitFor({timeout:15000});
    const value=await pic.evaluate(async image=>{
      await image.decode();
      const raw=await fetch(image.src).then(r=>r.arrayBuffer());
      const key=[...new Uint8Array(await crypto.subtle.digest('SHA-256',raw))].map(x=>x.toString(16).padStart(2,'0')).join('');
      return {exactSha:key,bytes:raw.byteLength,size:[image.naturalWidth,image.naturalHeight],url:image.src,offline:!navigator.onLine};
    });
    expect(value.bytes===proof.files[file].bytes&&value.exactSha===proof.files[file].sha256&&value.size.join(',')==='480,640','wrong displayed bytes: '+file);
    return value;
  }
  async function idle(){
    await iframe.locator('#caption').filter({hasText:'Ось'}).waitFor({timeout:35000});
    await iframe.locator('#say button[type=submit]:enabled').waitFor({timeout:35000,state:'attached'});
    await iframe.locator('#call[data-audio=idle]').waitFor({timeout:35000});
    // Hide the previous peek without modifying photo state or bypassing the
    // next request path. The full-screen viewer has its own check below.
    await call.evaluate(()=>{
      document.querySelector('[data-call-photo-peek=selfie] button')?.click();
      document.querySelector('dialog[open].preview-photo-dialog button[aria-label="Закрити фото"]')?.click();
    });
  }
  try{
    page.on('request',req=>{
      const uri=new URL(req.url());
      if(allowStale&&uri.pathname.endsWith(suppressed))otherForeground=true;
    });
    await page.goto(new URL('?video=1&call-review=1',base).href,{waitUntil:'domcontentloaded'});
    const response=await shaResp;
    expect(sha(await response.body())===bundleSha,'wrong candidate JS');
    await answer();
    await say('Покажи селфі з парку');
    const original=await exact('selfies-v5/'+id+'/day-park.jpg');
    await idle();
    const before=await call.evaluate(()=>window.qa.state());
    expect(before.active.includes(original.url),'URL not tracked');
    await say('Покажи селфі біля вікна ввечері');
    let t;
    try{
      await Promise.race([requested,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('Expected held photo request at HTTP server')),9500);})]);
    }catch(error){
      const current=await call.evaluate(()=>({test:window.qa.state(),caption:document.querySelector('#caption').textContent,
        visible:document.querySelector('[data-call-photo-peek=selfie]')?.outerHTML.slice(0,120),audio:document.querySelector('#call').dataset.audio}));
      throw Error(String(error)+' '+JSON.stringify(current));
    }finally{clearTimeout(t);}
    allowStale=true;
    await say('Скинь селфі в спортзалі ввечері');
    await call.evaluate(()=>{
      if(document.querySelector('#controls').hidden)document.querySelector('#surface').click();
      document.querySelector('#end').click();
    });
    await iframe.getByRole('button',{name:'Подзвонити знову'}).tap();
    allowBody();
    allowStale=false;
    const reset=await call.evaluate(()=>window.qa.state());
    expect(reset.revoked.includes(original.url)&&!reset.active.includes(original.url)&&reset.created.length===before.created.length&&reset.nativeSubmits===before.nativeSubmits+2,
      'older image URL leaked or a canceled request created one');
    await answer();
    expect(await iframe.locator('[data-call-photo-peek=selfie]').count()===0,'stale photo after redial');
    expect(await call.evaluate(()=>window.qa.state().created.length)===before.created.length,'canceled response created a late object URL');
    expect(!otherForeground,'request sent while previous photograph still pending');
    await say('Pokaż selfie w bibliotece');
    const daylight=await exact('selfies-v5/'+id+'/day-library.jpg');
    await idle();
    await call.evaluate((_,file)=>window.qa.quota(file),quota);
    await say('Покажи селфі на вечірній вулиці');
    const underQuota=await exact(quota);
    const quotaState=await call.evaluate(()=>window.qa.state());
    expect(quotaState.quotaErrors>0&&!await cacheFile(quota),'quota fault was not reached');
    await call.evaluate(()=>window.qa.quota(null));
    await idle();
    const until=Date.now()+15000;
    while(!await cacheFile(offlineFile)){
      if(Date.now()>until)throw Error('Missing warmed rehearsal JPEG for real offline test');
      await page.waitForTimeout(70);
    }
    await context.setOffline(true);
    try{
      await say('Покажи селфі в офісі');
      const offline=await exact(offlineFile);
      expect(offline.offline&&offline.url.startsWith('data:image/jpeg;'),'offline bytes path not active');
      await iframe.getByRole('button',{name:'Відкрити фото: Селфі',exact:true}).tap();
      const opened=await exact(offlineFile,true);
      expect(opened.exactSha===offline.exactSha,'offline viewer bytes differ');
      const count=await call.evaluate(()=>window.qa.state().nativeSubmits);
      expect(count===quotaState.nativeSubmits+1,'offline request was not a native submit');
      result.rows.push({device,id,quotaRejection:true,quotaSha:underQuota.exactSha,
        oldJpegUrlRevoked:true,pendingSubmitSuppressed:true,canceledRequestCreatedNoUrl:true,
        resetDaySha:daylight.exactSha,offlineReopenSha:opened.exactSha,nativeFormSubmissions:count});
    }finally{await context.setOffline(false);}
    expect(errors.length===0,'Unexpected JavaScript errors '+errors.join('; '));
  }finally{allowBody(); holds.delete('video-mode/'+stalled);await context.close();}
}
try{
  for(const [device,id] of [['iPhone 13','mira-1'],['iPhone SE','marko-3']])await verify(device,id);
  await mkdir(output,{recursive:true});
  await writeFile(path.join(output,engine+'-failure-paths.json'),JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result,null,2));
}finally{await browser.close();server.close();}
