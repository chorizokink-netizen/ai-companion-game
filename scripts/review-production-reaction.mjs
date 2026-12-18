import http from 'node:http';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {webkit,chromium,devices}=require(process.env.REACTION_PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(process.env.REACTION_DIST||'dist');
const prefix='/ai-companion-game/';
const engine=process.argv[2]||'webkit';
const rounds=Number(process.argv[3]||2);
assert.ok(['webkit','chromium'].includes(engine)&&Number.isSafeInteger(rounds)&&rounds>=1&&rounds<=25);
const types={'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css',
 '.json':'application/json','.png':'image/png','.webp':'image/webp','.jpeg':'image/jpeg','.svg':'image/svg+xml','.glb':'model/gltf-binary',
 '.m4a':'audio/mp4','.mp4':'video/mp4','.wav':'audio/wav','.wasm':'application/wasm','.onnx':'application/octet-stream'};
const server=http.createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  if(req.method!=='GET'||!pathname.startsWith(prefix)){res.writeHead(404).end();return;}
  const suffix=decodeURIComponent(pathname.slice(prefix.length))+(pathname.endsWith('/')?'index.html':'');
  const filename=path.resolve(root,suffix);
  if(!filename.startsWith(root+path.sep)){res.writeHead(404).end();return;}
  const bytes=await fs.readFile(filename);
  res.writeHead(200,{'content-type':types[path.extname(filename)]||'application/octet-stream'}).end(bytes);
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
const rows=[];
const input=[
 {text:'Мені сумно, я сьогодні дуже втомилася',clip:'empathy'},
 {text:'Нарешті вдалося! У мене чудова новина!',clip:'smile'},
 {text:'До зустрічі!',clip:'farewell'},
];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function examine(gender,portrait){
 const context=await browser.newContext({...devices['iPhone 13'],locale:'uk-UA'});
 await context.addInitScript(({gender,portrait})=>{
  Date.prototype.getHours=()=>12;
  if(location.pathname.endsWith('/video-mode/')){
   window.reactionProbeRows=[];
   window.__tykhoReactionProbe=row=>window.reactionProbeRows.push(row);
   const mic=class{start(){queueMicrotask(()=>this.onstart?.());}abort(){}};
   Object.defineProperty(window,'SpeechRecognition',{value:mic});
   Object.defineProperty(window,'webkitSpeechRecognition',{value:mic});
   return;
  }
  localStorage.setItem('tykho:age','true');
  localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
  localStorage.setItem('tykho:call-memory-browser','off');
  localStorage.setItem('tykho:call-video-v1',JSON.stringify({enabled:true,faces:{female:'',male:'',[gender]:portrait}}));
 },{gender,portrait});
 try{
  const page=await context.newPage();
  const url='http://127.0.0.1:'+server.address().port+prefix+'?video=1';
  await page.goto(url);
  const iframe=page.frameLocator('iframe[data-call-video-frame]');
  const frame=await page.locator('iframe[data-call-video-frame]').first().elementHandle().then(el=>el.contentFrame());
  await frame.waitForFunction(()=>document.querySelector('#call')?.dataset.screen==='incoming',{},{timeout:20000});
  await iframe.getByRole('button',{name:'Відповісти'}).tap();
  await frame.waitForFunction(()=>document.querySelector('#call')?.dataset.packVersion==='4',{},{timeout:20000});
  let previous=0;
  for(let trial=0;trial<rounds;trial++){
   const k=input[trial%input.length];
   await frame.waitForFunction(()=>{
    const c=document.querySelector('#call');return c?.dataset.audio==='idle'&&c?.dataset.clip==='listen'&&c?.dataset.motionSource==='leonid-v4';
   },{},{timeout:25000});
   await iframe.locator('#surface').tap();
   await iframe.getByRole('button',{name:'Написати',exact:true}).tap();
   await iframe.getByRole('textbox',{name:'Твоя репліка'}).fill(k.text);
   await iframe.getByRole('button',{name:'Надіслати',exact:true}).tap();
   let mark;
   try{
    await frame.waitForFunction(n=>window.reactionProbeRows?.length>n,previous,{timeout:25000});
    mark=await frame.evaluate(n=>window.reactionProbeRows[n],previous);
    previous++;
   }catch(error){
    if(error.name!=='TimeoutError')throw error;
    mark={portrait,clip:k.clip,status:'no-dispatch',ms:null};
   }
   assert.equal(mark.portrait,portrait);assert.equal(mark.clip,k.clip);
   rows.push({...mark,trial:trial+1});
   console.log(JSON.stringify({portrait,trial:trial+1,clip:k.clip,status:mark.status,ms:mark.ms}));
   await sleep(400);
  }
 }finally{await context.close();}
}
try{
 browser=await (engine==='chromium'?chromium:webkit).launch(engine==='chromium'?
  {channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']}:
  (process.env.REACTION_WEBKIT_PATH?{executablePath:process.env.REACTION_WEBKIT_PATH}:{}));
 await examine('female','mira-1');
 await examine('male','marko-1');
 const samples=rows.map(r=>Number.isFinite(r.ms)?r.ms:Infinity).sort((a,b)=>a-b);
 const at=q=>{const x=samples[Math.ceil(q*samples.length)-1];return Number.isFinite(x)?x:null};
 const result={engine,version:browser.version(),device:'Playwright iPhone 13 profile',n:rows.length,p50:at(.5),p95:at(.95),max:at(1),notMeasured:samples.filter(x=>!Number.isFinite(x)).length,rows};
 if(process.env.REACTION_RESULT)await fs.writeFile(process.env.REACTION_RESULT,JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result));
}finally{await browser?.close();await new Promise(r=>server.close(r));}
