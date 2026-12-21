import http from 'node:http';
import path from 'node:path';
import {createReadStream} from 'node:fs';
import {mkdir,readFile,readdir,stat,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {webkit,chromium,devices,expect} from '@playwright/test';
import sharp from 'sharp';

const run=promisify(execFile), wait=ms=>new Promise(r=>setTimeout(r,ms));
const dir=path.resolve(process.env.V5C_DIST??'dist');
const out=path.resolve(process.env.V5C_OUT??'status/review/integration-v5c');
const prior=process.env.V5C_PHASE==='before';
const proofOnly=process.env.V5C_CAPTURE!=='1';
const prefix='/ai-companion-game/';
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.mp4':'video/mp4','.m4a':'audio/mp4','.wasm':'application/wasm','.wav':'audio/wav'};
const wire=[];
const soak=Number(process.env.V5C_SOAK_SECONDS??0);
let nextSend=0;
const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://127.0.0.1');
    if(!url.pathname.startsWith(prefix)){res.writeHead(404).end();return;}
    const suffix=decodeURIComponent(url.pathname.slice(prefix.length))+(url.pathname.endsWith('/')?'index.html':'');
    const file=path.resolve(dir,suffix);
    if(!file.startsWith(dir+path.sep))throw Error('outside dist');
    const {size}=await stat(file);
    const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range??'');
    const from=range?Number(range[1]):0,to=range&&range[2]?Math.min(size-1,Number(range[2])):size-1;
    if(from>to){res.writeHead(416).end();return;}
    const type=types[path.extname(file)]??'application/octet-stream';
    if(soak)await wait(70);
    if(res.destroyed)return;
    res.writeHead(range?206:200,{'content-type':type,'accept-ranges':'bytes','content-length':to-from+1,
      ...range?{'content-range':`bytes ${from}-${to}/${size}`}:{}});
    if(req.method==='HEAD'){res.end();return;}
    const stream=createReadStream(file,{start:from,end:to,highWaterMark:16_384});
    res.on('close',()=>stream.destroy());
    if(!soak){
      if(suffix.includes('/media-reactions-v5c-'))stream.on('data',data=>wire.push({suffix,bytes:data.length}));
      stream.pipe(res);
    }else{
      for await(const packet of stream){
        nextSend=Math.max(nextSend,performance.now())+packet.length/1500;
        await wait(Math.max(0,nextSend-performance.now()));
        if(res.destroyed)break;
        if(suffix.includes('/media-reactions-v5c-'))wire.push({suffix,bytes:packet.length});
        if(!res.write(packet))await new Promise(r=>{const done=()=>{res.off('close',done);res.off('drain',done);r();};res.once('close',done);res.once('drain',done);});
      }
      if(!res.destroyed)res.end();
    }
  }catch{if(!res.headersSent)res.writeHead(404).end();else res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base=process.env.V5C_LIVE_URL??`http://127.0.0.1:${server.address().port}${prefix}`;
const chrome=process.env.V5C_ENGINE==='chromium';
const engine=chrome?chromium:webkit;
const report={phase:prior?'before':'after',physicalDevice:false,voice:'Web Speech fixture for unknown utterances; no physical microphone',profiles:[]};
await mkdir(out,{recursive:true});
function selected(p){return process.env.V5C_DEVICE?process.env.V5C_DEVICE===p:true;}
async function pssTree(pid,detail){
  if(process.platform!=='linux'||!pid)return null;
  try{
    const names=(await readdir('/proc')).filter(n=>/^\d+$/.test(n));
    const links=(await Promise.all(names.map(async n=>{
      const s=await readFile('/proc/'+n+'/stat','utf8').catch(()=>null);
      return s?[Number(n),Number(s.slice(s.lastIndexOf(')')+2).split(' ')[1]),s.slice(s.indexOf('(')+1,s.lastIndexOf(')'))]:null;
    }))).filter(Boolean);
    const set=new Set([pid]);let size;
    do{size=set.size;for(const [p,parent] of links)if(set.has(parent))set.add(p);}while(size!==set.size);
    const ids=[...set];
    const reads=await Promise.all(ids.map(n=>readFile('/proc/'+n+'/smaps_rollup','utf8').catch(()=>'')));
    const values=reads.map(x=>Number(x.match(/^Pss:\s+(\d+)/m)?.[1]??NaN)).filter(Number.isFinite);
    if(values.length!==set.size)return null;
    if(detail)detail.push(...ids.map((n,i)=>({name:links.find(row=>row[0]===n)?.[2]??'unknown',pssKiB:values[i]})));
    return values.reduce((a,b)=>a+b,0)/1024;
  }catch{return null;}
}
async function capture(page,name){
  await sharp(await page.screenshot({timeout:8000})).webp({quality:90}).toFile(path.join(out,name+'.webp'));
}
async function trimMotion(video,folder,windows){
  const raw=path.join(folder,'capture.webm');
  await video.saveAs(raw);
  const {stdout}=await run('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',raw]);
  const duration=Number(stdout.trim());
  if(!Number.isFinite(duration)||duration<4)throw Error('Missing screencast');
  for(const win of windows){
    const from=Math.min(duration-3.5,Math.max(0,win.start-.45));
    await run('ffmpeg',['-hide_banner','-loglevel','error','-y','-ss',String(from),'-i',raw,'-t','4',
      '-an','-vf','fps=24,scale=trunc(iw/2)*2:trunc(ih/2)*2','-c:v','libx264','-preset','fast','-crf','21','-pix_fmt','yuv420p',
      '-movflags','+faststart',path.join(out,win.name+'.mp4')]);
  }
}

try{
 for(const [device,hour,gender,slug] of [['iPhone 13',12,'female','iphone13-day'],['iPhone SE',23,'male','iphonese-night']]){
  if(!selected(device))continue;
  const launch=chrome?{executablePath:process.env.V5C_CHROMIUM??'/usr/bin/chromium',args:['--no-sandbox']}:{};
  const browserServer=await engine.launchServer(launch);
  const browser=await engine.connect(browserServer.wsEndpoint());
  const pid=browserServer.process().pid, startWire=wire.length;
  let crash=false,recordFolder;
  const windows=[];
  try{
    if(!prior&&!proofOnly)recordFolder=await mkdtemp(path.join(tmpdir(),'v5c-record-'));
    const context=await browser.newContext({...devices[device],locale:'uk-UA',
      ...recordFolder?{recordVideo:{dir:recordFolder,size:{width:360,height:720}}}:{}});
    const videoOrigin=performance.now();
    await context.addInitScript(({hour,gender})=>{
      Date.prototype.getHours=()=>hour;
      if(!location.pathname.includes('/video-mode/')){
        localStorage.setItem('tykho:age','true');
        localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
        localStorage.setItem('tykho:call-video-v1',JSON.stringify({enabled:true,faces:{female:'mira-1',male:'marko-1'}}));
        return;
      }
      window.reactionsSeen=[];
      class Voice extends EventTarget{
        getVoices(){return [{lang:'uk-UA',localService:true,name:'Тестовий локальний голос'}];}
        speak(u){setTimeout(()=>u.onstart?.(),0);setTimeout(()=>u.onend?.(),220);}
        cancel(){}
      }
      Object.defineProperty(window,'speechSynthesis',{configurable:true,value:new Voice()});
      Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text;}}});
      addEventListener('DOMContentLoaded',()=>{
        const call=document.querySelector('#call');
        new MutationObserver(rs=>{for(const r of rs)if(r.attributeName==='data-last-reaction'&&call.dataset.lastReaction)
          window.reactionsSeen.push(call.dataset.lastReaction);}).observe(call,{attributes:true,attributeFilter:['data-last-reaction']});
      },{once:true});
    },{hour,gender});
    const page=await context.newPage();page.on('crash',()=>{crash=true;});
    const requests=[];
    page.on('request',req=>{if(req.url().includes('/media-reactions-v5c-'))requests.push(req.url());});
    await page.goto(new URL('?video=1',base).href);
    const f=page.frameLocator('iframe[data-call-video-frame]'),call=f.locator('#call');
    await expect(call).toHaveAttribute('data-screen','incoming',{timeout:20_000});
    expect(requests).toEqual([]);
    await f.locator('#answer').tap();
    await expect(call).toHaveAttribute('data-first-frame',/\d+/,{timeout:22_000});
    await expect(call).toHaveAttribute('data-audio','idle',{timeout:25_000});
    if(!prior&&hour===23)await expect(call).toHaveAttribute('data-light-clip','nightListen',{timeout:9000});
    await expect(call).toHaveAttribute('data-clip','listen',{timeout:9000});
    await expect(call.locator('.film[data-front=true][data-ready=true]')).toBeVisible();
    await expect(f.locator('#controls')).toBeHidden();
    await expect(f.locator('#say')).toBeHidden();
    if(!prior)await expect(f.locator('#caption')).toBeEmpty({timeout:9000});
    const processesStart=[],processesEnd=[];
    const row={device,hour,resolution:await call.getAttribute('data-video-resolution'),firstFrameMs:Number(await call.getAttribute('data-first-frame')),
      videoNodes:await call.locator('video').count(),hasNightListening:await call.getAttribute('data-light-clip')==='nightListen',
      reactions:[],memoryStartMiB:await pssTree(pid,processesStart),processesStart,memorySamplesMiB:[]};
    if(!chrome)expect(row.videoNodes).toBe(1);
    if(!prior&&!chrome)await f.locator('canvas[data-h264]').evaluate(canvas=>{
      window.surfaceToggles=0;
      const observer=new MutationObserver(records=>{
        for(const record of records)if(record.oldValue==='true'&&canvas.dataset[record.attributeName.slice(5)]!=='true')window.surfaceToggles++;
      });
      observer.observe(canvas,{attributes:true,attributeOldValue:true,attributeFilter:['data-front','data-ready']});
    });
    if(!proofOnly){
      // Framing and room comparison without subtitle pixels obscuring the
      // lower part of the frame; leave the production setting untouched.
      const nativeFrame=await page.locator('iframe[data-call-video-frame]').elementHandle().then(el=>el.contentFrame());
      const transient=await nativeFrame.addStyleTag({content:'#caption{visibility:hidden!important}'});
      await capture(page,slug+'-'+report.phase);
      await transient.evaluate(el=>el.remove());
    }
    const submit=async str=>{
      await f.locator('#surface').tap();
      await f.locator('#text').tap();
      await f.locator('#say input').fill(str);
      await f.locator('#say button[type=submit]').tap();
    };
    const seen=()=>f.locator('body').evaluate(()=>window.reactionsSeen.slice());
    const verify=async (str,key,record=false)=>{
      const old=(await seen()).length;
      await submit(str);
      await expect.poll(async()=>(await seen()).slice(old),{timeout:12_000}).toEqual([key]);
      await expect(call).toHaveAttribute('data-clip',key,{timeout:5000});
      const actual=await f.locator('.film[data-front=true]').first().evaluate(v=>v.videoWidth);
      expect(actual).toBe(device==='iPhone SE'?540:720);
      if(record&&recordFolder)windows.push({name:slug+'-'+key,start:(performance.now()-videoOrigin)/1000});
      await expect(call).toHaveAttribute('data-clip','listen',{timeout:12_000});
      row.reactions.push(key);
    };
    if(!prior){
      await verify('Ого, це зовсім несподівано!', 'surprise',hour===12);
      const n=(await seen()).length;
      await submit('Ого, це зовсім несподівано!');
      await expect(call).toHaveAttribute('data-audio','idle',{timeout:12_000});
      await wait(1700);
      expect((await seen()).length).toBe(n);
      await verify('Так, згодна.', 'nodYes');
      await verify('Ні, навпаки.', 'shakeNo');
      await verify('Ха-ха, це смішно!',hour===23?'nightSmile':'quietLaugh',hour===23);
      if(!proofOnly){
        await submit('Скинь мені селфі з парку');
        await expect(f.locator('.preview-photo-peek img')).toBeVisible({timeout:15_000});
        await f.locator('.preview-photo-peek button').tap();
        await expect(f.locator('.call-photo-full[open] img')).toBeVisible({timeout:5000});
        await capture(page,slug+'-selfie');
        await page.keyboard.press('Escape');
      }
    }
    const started=performance.now();
    let turn=5;
    while(!prior&&performance.now()-started<soak*1000){
      const elapsed=performance.now()-started;
      turn++;
      const special=hour===23&&elapsed>=480_000&&turn%11===0?'lateYawn':elapsed>=48_000&&turn%7===0?'lookAside':null;
      const key=special??(row.reactions.at(-1)==='surprise'?'nodYes':'surprise');
      await verify(special?'Просто розмовляємо, часу вдосталь.':key==='surprise'?'Ого, це цікаво!':'Так, згодна.',key);
      row.memorySamplesMiB.push(await pssTree(pid));
      await wait(17_000);
    }
    row.soakSeconds=soak?(performance.now()-started)/1000:0;
    if(soak)row.networkShape={mbps:12,rttMs:70};
    row.browser=browser.version();row.crash=crash;
    Object.assign(row,await f.locator('body').evaluate(()=>{
      const canvas=document.querySelector('canvas[data-h264]');
      return {decodeHeapB:Number(canvas?.dataset.decoderHeap)||null,frameFallbacks:Number(canvas?.dataset.decoderRecoveries)||0,
        surfaceToggles:window.surfaceToggles??null};
    }));
    await expect(call.locator('.film[data-front=true][data-ready=true]')).toBeVisible();
    row.memoryEndMiB=await pssTree(pid,processesEnd);row.processesEnd=processesEnd;
    row.memoryDeltaMiB=row.memoryStartMiB!==null&&row.memoryEndMiB!==null?Math.round((row.memoryEndMiB-row.memoryStartMiB)*100)/100:null;
    row.reactionTransferBytes=wire.slice(startWire).reduce((n,r)=>n+r.bytes,0);
    row.reactionFetches=requests.length;
    console.log(JSON.stringify(row));
    report.profiles.push(row);
    if(soak)await writeFile(path.join(out,'memory-'+slug+'.json'),JSON.stringify(report,null,2)+'\n');
    expect(crash).toBe(false);
    if(!prior&&!chrome)expect(row.surfaceToggles,'Keep the decoded frame visible through local clip transitions').toBe(0);
    if(soak>=1200&&!chrome){
      expect(Number.isFinite(row.memoryDeltaMiB),'Browser-process PSS must be measured, not inferred').toBe(true);
      expect(row.soakSeconds).toBeGreaterThanOrEqual(1200);
      expect(row.frameFallbacks).toBe(0);
      expect(row.memoryDeltaMiB).toBeLessThanOrEqual(30*1e6/(1024*1024));
    }
    const recorded=page.video();
    await context.close();
    if(recorded&&windows.length)await trimMotion(recorded,recordFolder,windows);
  }finally{
    await browser.close();await browserServer.close();
    if(recordFolder)await rm(recordFolder,{recursive:true,force:true});
  }
 }
 await writeFile(path.join(out,report.phase+'-'+(chrome?'chromium':'webkit')+(process.env.V5C_DEVICE?'-'+process.env.V5C_DEVICE.replaceAll(' ','-').toLowerCase():'')+'.json'),JSON.stringify(report,null,2)+'\n');
}finally{server.closeAllConnections();server.close();}
