// Manual integration test; run by tools/run-call-server.mjs in QA mode.
// Never prints pairing secrets, tunnel hostname, submitted text or generated text.
import assert from 'node:assert/strict';
import {newCallId} from '../src/ai/call-brain.js';
import {pathToFileURL} from 'node:url';
import {readFile,stat} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import WebSocket from 'ws';

function audibleOffset(wav){
  assert.equal(wav.toString('ascii',8,12),'WAVE');
  assert.equal(wav.readUInt16LE(22),1);
  assert.equal(wav.readUInt16LE(34),16);
  const hz=wav.readUInt32LE(24);
  let at=12;
  while(at+8<=wav.length&&wav.toString('ascii',at,at+4)!=='data'){
    const n=wav.readUInt32LE(at+4);at+=8+n+(n&1);
  }
  assert.ok(at+8<=wav.length);
  const end=Math.min(wav.length,at+8+wav.readUInt32LE(at+4)),len=Math.round(hz/100);
  for(let off=at+8;off+len*2<=end;off+=len*2){
    let rms=0;
    for(let i=0;i<len;i++)rms+=(wav.readInt16LE(off+i*2)/32768)**2;
    if(Math.sqrt(rms/len)>.015)return Math.round((off-at-8)/2/hz*1000);
  }
  throw Error('Piper returned no audible frame');
}
const samples=[
  ['female','Привіт! Як минає твій день?'],
  ['male','Я втомився після довгої дороги. Про що поговоримо?'],
  ['female','Сьогодні я дуже радію.'],
  ['male','Мені вдалося спекти хліб.'],
];
const round=n=>Math.round(n);
const sockUrl=base=>base.replace(/^http/,'ws')+'/api/call/socket';

function wsTurn({base,origin,token,gender,message}){
  return new Promise((ok,no)=>{
    const start=performance.now();
    const out={gender};
    const ws=new WebSocket(sockUrl(base),{origin,handshakeTimeout:8000});
    const timer=setTimeout(()=>{ws.terminate();no(Error('WebSocket turn timeout'))},22000);
    ws.on('open',()=>ws.send(JSON.stringify({token,turn:{message,language:'uk',adultConfirmed:true,companion:{gender},callId:newCallId(),remember:false}})));
    ws.on('message',raw=>{
      try{
        const e=JSON.parse(raw);
        if(e.type==='sentence'&&e.seq===0)out.firstSentenceMs=round(performance.now()-start);
        if(e.type==='audio'&&e.seq===0){
          assert.equal(e.engine,'piper');
          out.firstAudioMs=round(performance.now()-start);
          out.leadingQuietMs=audibleOffset(Buffer.from(e.audio.base64,'base64'));
          out.audibleProxyMs=out.firstAudioMs+out.leadingQuietMs;
        }
        if(e.type==='error')throw Error('Call event error: '+e.code);
        if(e.type==='done'){out.mode=e.mode;out.fallback=e.fallback??null;out.done=true}
      }catch(err){ws.terminate();no(err)}
    });
    ws.on('error',no);
    ws.on('close',code=>{
      clearTimeout(timer);
      if(code===1000&&out.done&&out.firstAudioMs)ok(out);
      else no(Error('Incomplete call socket: '+code));
    });
  });
}
async function status(base,route,options){
  return fetch(base+route,{...options,signal:AbortSignal.timeout(6000)});
}
async function webSmoke({tunnel,link,site}){
  const {chromium,devices,expect}=await import(process.env.QUIET_CALL_QA_PLAYWRIGHT?pathToFileURL(process.env.QUIET_CALL_QA_PLAYWRIGHT).href:'@playwright/test');
  const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  try {
    const d=devices['iPhone 13'];
    const page=await browser.newPage({...d,locale:'uk-UA',serviceWorkers:'block'});
    const root=resolve(process.env.QUIET_CALL_QA_DIST);
    const origin=new URL(site).origin;
    // Replace static assets only, then use an actual Pages-origin browser context
    // and real HTTPS/WSS requests to the Windows owner's tunnel.
    const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
      '.css':'text/css; charset=utf-8','.json':'application/json','.webp':'image/webp',
      '.png':'image/png','.jpg':'image/jpeg','.glb':'model/gltf-binary','.svg':'image/svg+xml','.woff2':'font/woff2'};
    await page.route(site+'**',async route=>{
      const u=new URL(route.request().url());
      if(u.origin!==origin)return route.abort();
      const f=resolve(root,decodeURIComponent(u.pathname.slice(new URL(site).pathname.length))||'index.html');
      if(!f.startsWith(root+sep)||!(await stat(f).catch(()=>null))?.isFile())return route.fulfill({status:404,body:'Not found'});
      return route.fulfill({status:200,contentType:types[extname(f)]||'application/octet-stream',body:await readFile(f)});
    });
    const errs=[];
    page.on('pageerror',e=>errs.push(e.message));
    await page.addInitScript(()=>{
      localStorage.setItem('tykho:age','true');
      localStorage.setItem('tykho:avatar',JSON.stringify({name:'Міра',gender:'female',hair:'bob',outfit:'home'}));
      localStorage.setItem('tykho:tutorialSeen','true');
      const mark=window.__quietBench={submitted:0,playing:[]};
      document.addEventListener('submit',e=>{
        if(e.target.matches('.video-call-form')){mark.submitted=performance.now();mark.playing=[]}
      },true);
      const old=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(...args){
        if(mark.submitted&&this instanceof HTMLAudioElement)this.addEventListener('playing',()=>mark.playing.push(performance.now()),{once:true});
        return old.apply(this,args);
      };
      const start=AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start=function(at,...args){
        if(mark.submitted&&this.buffer?.duration>.15)mark.playing.push(performance.now()+Math.max(0,(at||0)-this.context.currentTime)*1000);
        return start.call(this,at,...args);
      };
    });
    const frames=[];
    page.on('websocket',s=>{
      if(s.url()===sockUrl(tunnel))s.on('framereceived',f=>{
        try{
          const x=JSON.parse(f.payload);
          if(x.type==='audio'&&x.seq===0)frames.push({firstPiper:x.engine==='piper',lead:audibleOffset(Buffer.from(x.audio.base64,'base64'))});
          if(x.type==='done')frames.push({mode:x.mode,fallback:x.fallback??null});
        }catch{}
      });
    });
    await page.goto(link,{timeout:45000,waitUntil:'domcontentloaded'});
    assert.equal(new URL(page.url()).origin,origin);
    const dial=page.getByRole('button',{name:'Подзвонити Мірі',exact:true});
    await expect(dial).toBeVisible({timeout:45000});await dial.tap();
    const active=page.locator('main[data-call-screen=active]');
    const accept=page.getByRole('button',{name:'Прийняти',exact:true});
    await expect(active.or(accept).first()).toBeVisible();
    if(await accept.isVisible())await accept.tap();
    await expect(active).toBeVisible();
    await expect(page.locator('.companion-canvas[data-call-scene=true][data-scene-ready=true] canvas')).toBeVisible({timeout:45000});
    const form=page.locator('.video-call-form');
    const timings=[];
    for(const text of ['Привіт! Як минає твій день?','Сьогодні я дуже радію.','Мені вдалося закінчити малюнок.']){
      const k=frames.length;
      await form.locator('input,textarea').fill(text);
      await form.locator('button[type=submit]').tap();
      await page.waitForFunction(()=>window.__quietBench.playing.length>0,undefined,{timeout:13000});
      for(let j=0;j<90&&!frames.slice(k).some(x=>x.mode);j++)await page.waitForTimeout(100);
      const details=frames.slice(k);
      const audio=details.find(x=>x.firstPiper),done=details.find(x=>x.mode);
      assert.ok(audio&&done,'Expected a real Piper frame plus completion');
      const playingMs=round(await page.evaluate(()=>window.__quietBench.playing[0]-window.__quietBench.submitted));
      timings.push({playingMs,audibleProxyMs:playingMs+audio.lead,mode:done.mode,fallback:done.fallback});
      await page.waitForFunction(()=>document.querySelector('main')?.getAttribute('data-call-phase')!=='speaking',undefined,{timeout:35000});
    }
    await page.getByRole('button',{name:'Завершити дзвінок',exact:true}).tap();
    await expect(active).not.toBeVisible();
    assert.deepEqual(errs,[]);
    return timings;
  } finally {await browser.close()}
}
export async function verify({local,tunnel,link,site,token,origin}){
  const auth={authorization:'Bearer '+token,origin};
  const good=await status(tunnel,'/api/call/health',{headers:auth});
  assert.equal(good.status,200);
  assert.equal(good.headers.get('access-control-allow-origin'),origin);
  assert.ok([401,403].includes((await status(tunnel,'/api/call/health',{headers:{origin}})).status));
  assert.equal((await status(tunnel,'/api/call/health',{headers:{...auth,origin:'https://example.com'}})).status,403);
  assert.equal((await status(tunnel,'/api/memory',{headers:auth})).status,404);
  const preflight=await status(tunnel,'/api/call/end',{method:'OPTIONS',headers:{origin,
    'access-control-request-method':'POST','access-control-request-headers':'authorization,content-type'}});
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),origin);
  const wire={loopback:[],tunnel:[]};
  for(const [gender,message] of samples)wire.loopback.push(await wsTurn({base:local,origin,token,gender,message}));
  for(const [gender,message] of samples)wire.tunnel.push(await wsTurn({base:tunnel,origin,token,gender,message}));
  console.log(JSON.stringify({wire},null,2));
  if(process.env.QUIET_CALL_QA_DIST)console.log(JSON.stringify({pagesOriginCandidateBuild:await webSmoke({tunnel,link,site})},null,2));
}
