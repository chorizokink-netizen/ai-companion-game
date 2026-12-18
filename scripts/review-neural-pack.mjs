import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {webkit,devices} from '@playwright/test';
import assert from 'node:assert/strict';

const ids=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'];
const roles=['listen','think','smile','empathy','greet','farewell'];
const scope='/ai-companion-game/';
const dist=resolve(process.argv[2]??'dist');
const output=resolve(process.argv[3]??'status/review/neural-pack/browser.json');
const revision=process.argv[4]??'v3';
assert(['v1','v2','v3','v4'].includes(revision),'Pass v1, v2, v3 or v4 as the third positional argument');
const packVersion=Number(revision.slice(1));
const expectedDimensions=packVersion>1?[720,1280]:[360,640];
const content={'.html':'text/html','.js':'application/javascript','.json':'application/json','.mp4':'video/mp4',
  '.webmanifest':'application/manifest+json','.png':'image/png','.webp':'image/webp','.wasm':'application/wasm',
  '.svg':'image/svg+xml','.css':'text/css','.mjs':'text/javascript','.wav':'audio/wav','.mp3':'audio/mpeg'};
const probe=`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Neural pack video probe</title>
<style>body{margin:0;background:#f0f}video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}</style>
<video muted playsinline></video>`;
let deny=false, packReads=0, denied=0;
const packPaths=[];
const server=createServer(async (req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost'),path=decodeURIComponent(url.pathname);
    if(!path.startsWith(scope))return res.writeHead(404).end();
    const relative=path.slice(scope.length);
    if(relative==='__neural_pack_probe')return res.writeHead(200,{'content-type':'text/html'}).end(probe);
    const file=resolve(dist,relative||'index.html');
    if(!file.startsWith(dist+sep))return res.writeHead(404).end();
    if(relative.startsWith('neural-packs/')){
      packReads++;packPaths.push(relative);
      if(deny){denied++;return res.writeHead(503).end()}
    }
    const body=await readFile(file),type=content[extname(file)]??'application/octet-stream';
    const match=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range??'');
    if(match){
      const start=Number(match[1]),end=Math.min(match[2]?+match[2]:body.length-1,body.length-1);
      if(start>=body.length||start>end)return res.writeHead(416,{'content-range':`bytes */${body.length}`}).end();
      const cut=body.subarray(start,end+1);
      return res.writeHead(206,{'content-type':type,'accept-ranges':'bytes','content-length':cut.length,
        'content-range':`bytes ${start}-${end}/${body.length}`}).end(cut);
    }
    res.writeHead(200,{'content-type':type,'content-length':body.length,'accept-ranges':'bytes','cache-control':'no-store'});
    res.end(req.method==='HEAD'?undefined:body);
  }catch{res.writeHead(404).end()}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await webkit.launch();
const rows=[],calls=[];
const persist=async()=>{
  await mkdir(resolve(output,'..'),{recursive:true});
  await writeFile(output,JSON.stringify({scope:'WebKit '+browser.version()+' '+process.platform+', phone profiles, local HTTP; no physical iPhone Wi-Fi or mobile network timings',results:rows,calls},null,2)+'\n');
};

try{
  for(const phone of ['iPhone 13','iPhone SE (3rd gen)']){
    const context=await browser.newContext(devices[phone]);
    const page=await context.newPage();
    await page.goto(origin+scope+'__neural_pack_probe');
    await page.evaluate(async ()=>{
      await navigator.serviceWorker.register('./sw.js');
      await navigator.serviceWorker.ready;
      if(!navigator.serviceWorker.controller)await new Promise((ok,fail)=>{
        navigator.serviceWorker.addEventListener('controllerchange',ok,{once:true});
        setTimeout(()=>fail(Error('No service worker controller')),18000);
      });
      window.warmPortrait=(portraitId,version,background=false)=>new Promise((resolve,reject)=>{
        const mc=new MessageChannel(),begin=performance.now();
        const timer=setTimeout(()=>reject(Error('Warm timeout for '+portraitId)),95000);
        mc.port1.onmessage=event=>{clearTimeout(timer);mc.port1.close();resolve({...event.data,ms:performance.now()-begin})};
        navigator.serviceWorker.controller.postMessage({type:'NEURAL_PACK_PREFETCH_V'+version+(background?'_BACKGROUND':''),portraitId},[mc.port2]);
      });
      window.readFrame=(url,mode)=>new Promise((resolve,reject)=>{
        const v=document.querySelector('video');
        const timer=setTimeout(()=>reject(Error('First frame timeout '+url+' '+mode)),7000);
        const t0=performance.now();
        const finish=()=>{
          clearTimeout(timer);
          const box=v.getBoundingClientRect();
          const canvas=document.createElement('canvas');
          canvas.width=32;canvas.height=48;
          const ctx=canvas.getContext('2d');ctx.drawImage(v,0,0,32,48);
          const pixels=ctx.getImageData(0,0,32,48).data;
          let lit=0;
          for(let i=0;i<pixels.length;i+=4)if(Math.max(pixels[i],pixels[i+1],pixels[i+2])>20)lit++;
          const result={ms:performance.now()-t0,width:v.videoWidth,height:v.videoHeight,box:[box.width,box.height],
            viewport:[innerWidth,innerHeight],lit:lit/(32*48)};
          v.pause();v.onerror=null;resolve(result);
        };
        v.onerror=()=>{clearTimeout(timer);reject(Error('Video error '+v.error?.code+' '+url))};
        v.muted=true;v.src=url;
        v.play().then(()=>v.requestVideoFrameCallback(finish),reject);
      });
    });
    try {
      for(const id of ids){
        const manifest=JSON.parse(await readFile(resolve(dist,'neural-packs',revision,id,'manifest.json'),'utf8'));
        assert.equal(manifest.version,packVersion);
        assert.deepEqual([manifest.width,manifest.height],expectedDimensions);
        const path='neural-packs/'+revision+'/'+id+'/';
        const startReads=packReads;
        const cold=await page.evaluate(async ({id,path,listen,version})=>{
          const warming=window.warmPortrait(id,version);
          const first=await window.readFrame(path+listen,'cold-localhost');
          return {first,warm:await warming};
        },{id,path,version:packVersion,listen:manifest.assets.listen.file});
        assert.equal(cold.warm.ok,true);
        assert.equal(cold.warm.alreadyCached,false);
        if(packVersion>1)assert(cold.warm.bytes<=(packVersion===4?12_000_000:8_000_000));
        const deferred=packVersion===4?manifest.phrases.filter(clip=>clip.tier==='background'):[];
        if(packVersion===4)assert.equal(deferred.length,30);
        const sawDeferred=()=>packPaths.slice(startReads).some(item=>deferred.some(clip=>item===path+clip.file));
        assert.equal(sawDeferred(),false,'deferred video requested while warming startup');
        const count=packReads-startReads;
        const background=deferred.length?await page.evaluate(({id,version})=>
          window.warmPortrait(id,version,true),{id,version:packVersion}):null;
        if(background){
          assert.equal(background.ok,true);
          assert.equal(background.bytes,deferred.reduce((total,clip)=>total+clip.bytes,0));
          assert.equal(sawDeferred(),true);
        }
        deny=true;
        const before=packReads;
        const hot=await page.evaluate(async ({id,path,listen,phrase,extra,states,version})=>{
          const control=await window.warmPortrait(id,version);
          const partial=await fetch(path+listen,{headers:{Range:'bytes=0-1'}});
          const first=[];
          first.push(await window.readFrame(path+listen,'offline-listen'));
          first.push(await window.readFrame(path+phrase,'offline-phrase'));
          if(extra)first.push(await window.readFrame(path+extra,'offline-background-phrase'));
          for(const clip of states) await window.readFrame(path+clip,'offline-state');
          return {control,partial:{status:partial.status,range:partial.headers.get('content-range'),size:(await partial.arrayBuffer()).byteLength},first};
        },{id,path,version:packVersion,listen:manifest.assets.listen.file,phrase:manifest.phrases[0].file,extra:deferred.at(-1)?.file,
          states:roles.slice(1).map(role=>manifest.assets[role].file)});
        deny=false;
        assert.equal(packReads-before,0,'offline playback unexpectedly reached the origin');
        assert.equal(hot.control.ok,true);
        assert.equal(hot.control.alreadyCached,true);
        assert.equal(hot.partial.status,206);
        assert.equal(hot.partial.size,2);
        for(const frame of [cold.first,...hot.first]){
          assert.deepEqual(frame.box,frame.viewport);
          assert.deepEqual([frame.width,frame.height],[manifest.width,manifest.height]);
          assert(frame.lit>.6);
        }
        const round=v=>Math.round(v*10)/10;
        rows.push({phone,id,packVersion,bytes:cold.warm.bytes,
          coldFirstFrameMs:round(cold.first.ms),coldPackReadyMs:round(cold.warm.ms),
          warmListenMs:round(hot.first[0].ms),warmPhraseMs:round(hot.first[1].ms),coldPackRequests:count,
          offlineOriginRequests:packReads-before,cachedRange:hot.partial.range,dimensions:[manifest.width,manifest.height],
          ...(background?{deferredBytes:background.bytes,deferredReadinessMs:round(background.ms),
            cacheOnlyDeferredFirstFrameMs:round(hot.first[2].ms),deferredCount:deferred.length}:{}),
        });
        console.log(rows.at(-1));
      }
    }finally{await context.close();deny=false}
  }
  assert.equal(denied,0);
  await persist();
  // Real entry, using the existing iPhone standalone detection and the real
  // greeting. Only the standalone flag/hour are emulated; no clip or sound stubs.
  for(const phone of ['iPhone 13','iPhone SE (3rd gen)']){
    for(const [id,name] of [['mira-1','Міра'],['marko-1','Марко']]){
      const context=await browser.newContext({...devices[phone],locale:'uk-UA',timezoneId:'UTC'});
      const page=await context.newPage();
      const pageErrors=[];
      page.on('pageerror',error=>pageErrors.push(String(error)));
      await page.addInitScript(()=>{
        Object.defineProperty(navigator,'standalone',{configurable:true,get:()=>true});
        Date.prototype.getHours=()=>12;
        globalThis.__packCallTimes={};
        new MutationObserver(()=>{
          const main=document.querySelector('main[data-call-screen]');
          const screen=main?.dataset.callScreen;
          if(screen==='incoming'||screen==='active')globalThis.__packCallTimes[screen]??=performance.now();
          if(main?.dataset.neuralPackClip==='intro-day'&&!globalThis.__packIntroTransition){
            const active=document.querySelector('[data-neural-pack-video][data-front=true]');
            const old=document.querySelector('[data-neural-pack-video][data-ready=true][data-front=false]');
            globalThis.__packIntroTransition={previousFrameHeld:!!old?.videoWidth,priorPaused:old?.paused??null,
              activeDissolve:active?.dataset.dissolve==='true'};
          }
        }).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['data-neural-pack-clip','data-ready','data-front']});
      });
      const button=name=>page.getByRole('button',{name,exact:true});
      try{
        await page.goto(origin+scope+'?video=neural&portrait='+id+(packVersion===1?'&pack=sd':packVersion===2?'&pack=hd':packVersion===3?'&pack=voice':''),{waitUntil:'domcontentloaded'});
        await button('Мені є 18').tap();
        await button(name).tap();
        const active=page.locator('main[data-call-screen=active]');
        await active.waitFor({timeout:15000});
        await page.waitForFunction(()=>performance.getEntriesByName('tykho:neural-pack-prefetched').length>0,null,{timeout:20000});
        await page.waitForFunction(()=>['listen','greet','smile'].includes(document.querySelector('main')?.dataset.neuralPackClip),null,{timeout:12000});
        if(packVersion===4)await page.waitForFunction(()=>performance.getEntriesByName('tykho:neural-pack-background-prefetched').length>0,null,{timeout:30000});
        deny=true;
        const before=packReads;
        await button('Керування дзвінком').tap();
        await page.waitForFunction(()=>document.querySelector('main')?.dataset.neuralPackClip==='intro-day',null,{timeout:8000});
        const transition=await page.evaluate(()=>{
          const active=document.querySelector('[data-neural-pack-video][data-front=true]');
          const warm=performance.getEntriesByName('tykho:neural-pack-prefetched')[0]?.startTime;
          const revision=Number(document.querySelector('main')?.dataset.neuralPackVersion);
          const frame=performance.getEntriesByName('tykho:neural-pack-first-frame')[0]?.startTime;
          const deferred=performance.getEntriesByName('tykho:neural-pack-background-prefetched')[0]?.startTime;
          const deferredRequest=performance.getEntriesByName('tykho:neural-pack-background-requested')[0]?.startTime;
          const {incoming,active:callStart}=globalThis.__packCallTimes;
          return {revision,incoming:Number.isFinite(incoming),warmCompletedWhileRinging:warm<=callStart,
            deferredRequestedAfterFirstFrame:Number.isFinite(deferredRequest)?deferredRequest>=frame:null,
            deferredCompleteAfterFirstFrame:Number.isFinite(deferred)?deferred>=frame:null,
            activeCallToFirstFrameMs:Number.isFinite(frame)&&Number.isFinite(callStart)?Math.round(frame-callStart):null,muted:active?.muted,width:active?.videoWidth,height:active?.videoHeight,
            ...globalThis.__packIntroTransition,readyState:active?.readyState,
            audioTracks:active?.audioTracks?.length??null};
        });
        assert(transition.incoming);
        assert.equal(transition.muted,false);
        assert(transition.readyState>=2);
        assert.equal(transition.revision,packVersion);
        if(packVersion===4){
          assert.equal(transition.deferredRequestedAfterFirstFrame,true);
          assert.equal(transition.deferredCompleteAfterFirstFrame,true);
        }
        assert.deepEqual([transition.width,transition.height],expectedDimensions);
        assert.equal(transition.previousFrameHeld,true,JSON.stringify(transition));
        assert.equal(transition.priorPaused,true,JSON.stringify(transition));
        await page.waitForFunction(()=>document.querySelector('main')?.dataset.neuralPackClip==='listen',null,{timeout:8000});
        assert.equal(packReads-before,0);
        assert.deepEqual(pageErrors,[]);
        calls.push({phone,id,...transition,clip:'intro-day',returnedTo:'listen',offlineOriginRequests:packReads-before});
        console.log(calls.at(-1));
        await persist();
      }finally{deny=false;await context.close()}
    }
  }
}finally{
  await browser.close();
  await new Promise(ok=>server.close(ok));
}
