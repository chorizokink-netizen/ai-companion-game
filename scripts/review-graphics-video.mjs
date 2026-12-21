import http from 'node:http';
import path from 'node:path';
import {createReadStream} from 'node:fs';
import {mkdir,stat,writeFile} from 'node:fs/promises';
import {chromium,devices,webkit,expect} from '@playwright/test';

const prefix='/ai-companion-game/';
const root=path.resolve(process.env.VIDEO_MODE_DIST??'dist');
const appRoot=path.resolve(process.env.VIDEO_MODE_APP_DIST??root);
const out=path.resolve(process.env.VIDEO_GRAPHICS_REVIEW??'status/review/graphics-v1/graphics-video-receipts');
const native=process.env.VIDEO_MODE_ENGINE==='chromium';
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css',
 '.json':'application/json','.webp':'image/webp','.jpeg':'image/jpeg','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml',
 '.glb':'model/gltf-binary','.mp4':'video/mp4','.m4a':'audio/mp4','.wav':'audio/wav','.wasm':'application/wasm','.onnx':'application/octet-stream'};
const server=http.createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  if(!pathname.startsWith(prefix)){res.writeHead(404).end();return;}
  const name=decodeURIComponent(pathname.slice(prefix.length))+(pathname.endsWith('/')?'index.html':'');
  const top=name.startsWith('video-mode/')?root:appRoot;
  const file=path.resolve(top,name);
  if(!file.startsWith(top+path.sep)){res.writeHead(404).end();return;}
  const st=await stat(file);
  if(!st.isFile()){res.writeHead(404).end();return;}
  const range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  let start=0,end=st.size-1;
  if(range){
   start=Number(range[1]);if(range[2])end=Math.min(end,Number(range[2]));
   if(start>end){res.writeHead(416,{'content-range':'bytes */'+st.size}).end();return;}
  }
  res.writeHead(range?206:200,{'content-type':types[path.extname(name)]??'application/octet-stream','accept-ranges':'bytes',
   'content-length':end-start+1,...range?{'content-range':`bytes ${start}-${end}/${st.size}`}:{}});
  if(req.method==='HEAD'){res.end();return;}
  const stream=createReadStream(file,{start,end});res.on('close',()=>stream.destroy());stream.pipe(res);
 }catch{if(!res.headersSent)res.writeHead(404).end();else res.end();}
});
await new Promise(r=>server.listen(Number(process.env.VIDEO_MODE_LOCAL_PORT??0),'127.0.0.1',r));
const url=process.env.VIDEO_MODE_URL??'http://127.0.0.1:'+server.address().port+prefix;
await mkdir(out,{recursive:true});
const browser=native?await chromium.launch({executablePath:process.env.VIDEO_MODE_CHROMIUM??undefined,args:['--no-sandbox']}):
 await webkit.launch(process.env.VIDEO_MODE_WEBKIT_EXECUTABLE?{executablePath:process.env.VIDEO_MODE_WEBKIT_EXECUTABLE}:{});
const data={engine:native?'Chromium':'WebKit',browser:browser.version(),physicalDevice:false,input:'typed synthetic prompts; voice fixture only for system',rows:[]};
try{
 for(const [device,gender] of [['iPhone 13','female'],['iPhone SE','male'],['iPhone 13','male'],['iPhone SE','female']]){
  const context=await browser.newContext({...devices[device],locale:'uk-UA'});
  await context.addInitScript(gender=>{
   Date.prototype.getHours=()=>12;
   if(!location.pathname.includes('/video-mode/')){
    localStorage.setItem('tykho:age','true');
    localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
    localStorage.setItem('tykho:call-video-v1',JSON.stringify({enabled:true,faces:{female:'mira-1',male:'marko-1'}}));
    return;
   }
   window.review={audible:[],speech:0,submittedAt:null,clips:[]};
   addEventListener('submit',event=>{
    if(event.isTrusted&&event.target.id==='say')window.review.submittedAt=performance.now();
   },true);
   addEventListener('DOMContentLoaded',()=>{
    const node=document.getElementById('call');
    if(node)new MutationObserver(()=>window.review.clips.push(node.dataset.clip)).observe(node,{attributes:true,attributeFilter:['data-clip']});
   },{once:true});
   const api=window.AudioBufferSourceNode?.prototype;
   if(api) {
    const start=api.start;
    api.start=function(...args){
     if(this.buffer?.length>1000&&this.buffer.getChannelData(0).some(x=>Math.abs(x)>0.001)){
      const call=document.querySelector('#call');
      window.review.audible.push({at:performance.now(),samples:this.buffer.length,hz:this.buffer.sampleRate,clip:call?.dataset.clip??null});
     }
     return start.apply(this,args);
    };
   }
   class SystemFixture extends EventTarget{
    getVoices(){return [{lang:'uk-UA',localService:true,name:'Тестовий український голос'}];}
    speak(voice){if(voice.volume!==0)window.review.speech++;setTimeout(()=>voice.onstart?.(),0);setTimeout(()=>voice.onend?.(),350);}
    cancel(){}
   }
   Object.defineProperty(window,'speechSynthesis',{configurable:true,value:new SystemFixture()});
   Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text;}}});
  },gender);
  const page=await context.newPage(), requests=[];
  try{
   page.on('response',resp=>{const p=new URL(resp.url()).pathname;if(p.includes('media-mobile-'))requests.push({path:p,status:resp.status()});});
   await page.goto(new URL('?video=1&call-review=1',url).href);
   const frame=page.frameLocator('iframe[data-call-video-frame]'), call=frame.locator('#call');
   await frame.getByRole('button',{name:'Відповісти'}).tap({timeout:20000});
   const expected=device==='iPhone SE'?[540,960]:[720,1280];
   await expect(call).toHaveAttribute('data-video-resolution',expected.join('x'),{timeout:20000});
   // The opening loop can expose 'listen' before the asynchronous greeting
   // starts. Wait for its actual audio (or the explicit system fixture),
   // then ensure the form is accepting turns before submitting.
   await expect.poll(()=>frame.locator('body').evaluate(()=>window.review.audible.length+window.review.speech),{timeout:20000}).toBeGreaterThan(0);
   await expect(call).toHaveAttribute('data-clip','listen',{timeout:25000});
   const media=()=>frame.locator('.film[data-front=true]').first().evaluate(v=>{
    const canvas=v instanceof HTMLCanvasElement;
    return {width:canvas?v.width:v.videoWidth,height:canvas?v.height:v.videoHeight,
      currentTime:v.currentTime,renderer:v.dataset.renderer??'native'};
   });
   const first=await media();
   await expect.poll(async()=>{const v=await media();return v.currentTime!==first.currentTime},{timeout:2000}).toBe(true);
   const face=gender==='male'?'marko-1':'mira-1';
   await expect(call).toHaveAttribute('data-portrait',face);
   await expect(call).toHaveAttribute('data-audio','idle',{timeout:14000});
   expect([first.width,first.height]).toEqual(expected);
   const name=face+'-'+expected[0];
   await page.screenshot({path:path.join(out,name+'.png'),scale:'css'});
   const write=frame.getByRole('button',{name:'Написати',exact:true});
   if(!await write.isVisible())await frame.locator('#surface').tap();
   await write.tap();
   const composer=frame.getByRole('textbox',{name:'Твоя репліка'});
   await composer.fill('Нарешті вдалося!');
   await expect(composer).toHaveValue('Нарешті вдалося!');
   await expect(frame.getByRole('button',{name:'Надіслати',exact:true})).toBeEnabled();
   // Trusted keyboard submit is dependable even when the emulated mobile
   // keyboard layout makes a coordinate tap land on a neighboring control.
   await composer.press('Enter');
   const body=frame.locator('body');
   await expect.poll(()=>body.evaluate(()=>window.review.submittedAt),{timeout:4000}).not.toBeNull();
   const clip='rich-'+(gender==='male'?'marko':'mira')+'-joy-01';
   const submittedAudio=(_,key)=>{
    const q=window.review;
    return q.audible.find(a=>a.at>q.submittedAt&&a.clip===key)??null;
   };
   await expect.poll(()=>body.evaluate(submittedAudio,clip),{timeout:15000}).not.toBeNull();
   await expect(call).toHaveAttribute('data-reply','cached');
   await expect(call).toHaveAttribute('data-speech-revision','v3');
   const signedUrl=requests.find(r=>r.status===200&&r.path.includes('/'+face+'/')&&r.path.endsWith('/manifest.json'));
   expect(signedUrl?.path).toContain('/media-mobile-'+expected[0]+'-');
   await expect(call).toHaveAttribute('data-clip','listen',{timeout:20000});
   data.rows.push({device,face,pixels:expected,renderer:first.renderer,exactClip:clip,pcm:await body.evaluate(submittedAudio,clip),manifest:signedUrl.path});
   await writeFile(path.join(out,'results.json'),JSON.stringify(data,null,2)+'\n');
  }catch(error){
   data.errors??=[];
   data.errors.push({device,gender,error:String(error),requests,review:await page.frameLocator('iframe[data-call-video-frame]').locator('body').evaluate(()=>window.review,undefined,{timeout:1500}).catch(()=>null)});
   await writeFile(path.join(out,'results.json'),JSON.stringify(data,null,2)+'\n');
  }finally{await context.close();}
 }
 console.log(JSON.stringify(data));
 if(data.errors?.length)process.exitCode=1;
} finally {await browser.close();server.closeAllConnections();server.close();}
