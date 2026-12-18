import http from "node:http";
import fs from "node:fs/promises";
import {createReadStream} from "node:fs";
import {createHash} from "node:crypto";
import path from "node:path";
import { createRequire } from "node:module";
import {fileURLToPath} from "node:url";
const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(here,"../../..");
const req=createRequire(path.join(process.env.IDLE_PLAYWRIGHT_ROOT||root,"package.json"));
const {chromium,webkit,devices}=req(process.env.IDLE_PLAYWRIGHT_MODULE||"playwright");
const pack=path.resolve(process.env.IDLE_PACK_ROOT||path.join(root,"public/neural-packs/v4"));
const type={".html":"text/html; charset=utf-8",".mp4":"video/mp4",".png":"image/png",".mjs":"text/javascript",".json":"application/json"};
const ids=["mira-1","mira-2","mira-3","marko-1","marko-2","marko-3"];
const server=http.createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,"http://127.0.0.1").pathname;
  const source=/^\/fixture\/speech\/((?:mira|marko)-[1-3])\/say-hello\.mp4$/.exec(pathname);
  if(!source&&!/^\/(?:status\/review\/neural-v[4567][\w/-]*|src\/ai\/neural-idle-[\w-]+)\.[a-z0-9]+$/i.test(pathname)){res.writeHead(404).end();return;}
  const f=source?path.join(pack,source[1],"say-hello.mp4"):path.join(root,pathname.slice(1));
  const size=(await fs.stat(f)).size;
  const range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  let a=0,b=size-1;
  if(range){
   a=Number(range[1]);b=Math.min(b,range[2]?Number(range[2]):b);
   if(a>b||a>=size){res.writeHead(416,{"Content-Range":"bytes */"+size}).end();return;}
  }
  res.writeHead(range?206:200,{"Content-Type":type[path.extname(f)]||"application/octet-stream",
   "Content-Length":b-a+1,"Accept-Ranges":"bytes","Cache-Control":"max-age=300",...(range?{"Content-Range":`bytes ${a}-${b}/${size}`}:{})});
  if(req.method==="HEAD")res.end();else createReadStream(f,{start:a,end:b}).pipe(res);
 }catch(e){if(!res.headersSent)res.writeHead(404);res.end(String(e));}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const base=`http://127.0.0.1:${server.address().port}/status/review/neural-v7-idle/call.html`;
const engine=process.argv[2]||"chromium";
const mode=process.argv[3]||"bench";
if(mode==="serve"){
 console.log(base); await new Promise(()=>{});
}
const browser=await (engine==="webkit"?webkit:chromium).launch({headless:true,
 ...(engine==="chromium"?{...(process.env.IDLE_CHROMIUM_PATH?{executablePath:process.env.IDLE_CHROMIUM_PATH}:{channel:"chrome"}),args:["--autoplay-policy=no-user-gesture-required","--disable-background-timer-throttling","--use-angle=swiftshader","--enable-unsafe-swiftshader"]}:(process.env.IDLE_WEBKIT_PATH?{executablePath:process.env.IDLE_WEBKIT_PATH}:{}))});
const contextOptions={...devices["iPhone 13"],defaultBrowserType:engine,acceptDownloads:false};
const context=mode==="bench50"?null:await browser.newContext(contextOptions);
const tasks=process.argv[4]?[process.argv[4]]:ids;
const out=path.resolve(process.env.IDLE_TEMP||path.join(here,".local"));
await fs.mkdir(out,{recursive:true});
// Same deterministic playback positions in both variants, including the three
// prior v7 probe positions. No synthetic decode, pre-advanced state or head start.
const phasesPerPortrait=[1.36,8.52,25.72,3.8,14.4,22.64,38.16,46.84,55.4];
const stats=(rows,key)=> {
 const a=rows.map(x=>Number.isFinite(x[key])?x[key]:Infinity).sort((a,b)=>a-b);
 const at=q=>{const x=a[Math.ceil(a.length*q)-1];return Number.isFinite(x)?x:null};
 return {n:a.length,p50:at(.5),p95:at(.95),max:at(1),notMeasured:a.filter(x=>!Number.isFinite(x)).length};
};
async function bench50(){
 const anchors=JSON.parse(await fs.readFile(path.join(here,"anchors.json"),"utf8"));
 for(const who of ids){
  const found=createHash("sha256").update(await fs.readFile(path.join(pack,who,"say-hello.mp4"))).digest("hex");
  if(found!==anchors[who].speech.sha256)throw Error("Non-matching v7 speech fixture for "+who);
 }
 const checkpoint=path.join(out,`reaction-${engine}.checkpoint.json`);
 const trialOnly=process.env.IDLE_TRIAL?Number(process.env.IDLE_TRIAL):null;
 const variantOnly=process.env.IDLE_VARIANT;
 if((trialOnly!==null||variantOnly)&&(!process.argv[4]||(trialOnly!==null&&(!Number.isInteger(trialOnly)||trialOnly<1||trialOnly>9))||
   (variantOnly&&!["before","after"].includes(variantOnly))))throw Error("Invalid isolated trial selector");
 const rows=process.env.IDLE_CONTINUE==="1"?JSON.parse(await fs.readFile(checkpoint,"utf8")):[];
 const tag=x=>`${x.variant}/${x.portrait}/${x.trial}`;
 const seen=new Set(rows.map(tag));
 if(seen.size!==rows.length)throw Error("Invalid duplicate trials in reaction benchmark checkpoint");
 for(const who of tasks){
  const i=ids.indexOf(who);
  const phases=phasesPerPortrait.slice(0,i<2?9:8).map((t,j)=>j<3?t:(t+i*.924)%59);
  for(const legacy of i%2?[false,true]:[true,false]){
   const variant=legacy?"before":"after";
   if(variantOnly&&variantOnly!==variant)continue;
   const c=await browser.newContext(contextOptions);
   try {
    for(const [trial,phase] of phases.entries()){
     if(trialOnly!==null&&trialOnly!==trial+1)continue;
     if(seen.has(tag({variant,portrait:who,trial:trial+1})))continue;
     for(let setup=1;setup<=3;setup++){
     const page=await c.newPage();
     const requests=[];
     let signalIssued=false;
     try {
      page.on("request",r=>{if(/-smile\.mp4(?:\?|$)/.test(r.url()))requests.push(Date.now());});
      await page.goto(base+`?who=${who}&light=day&seed=17653&bench=1`+(legacy?"&legacy=1":"")+(engine==="webkit"?"&framePhase=1":""));
      await page.waitForFunction(()=>window.preview?.ready,{},{timeout:10000});
      await page.locator("#connect").click();
      await page.waitForFunction(()=>window.__error||document.querySelector("#reply").disabled===false,{},{timeout:12000});
      if(await page.evaluate(()=>window.__error))throw Error(await page.evaluate(()=>window.__error));
      await page.evaluate(t=>Promise.race([window.preview.phase(t),new Promise((_,no)=>setTimeout(()=>no(Error("phase seek timeout")),6000))]),phase);
      await page.waitForTimeout(300);
      signalIssued=true;
      await page.locator("#reply").click();
      let timeout;
      try {
       await page.waitForFunction(legacy=>window.__error||window.preview.events.some(e=>e.kind===(legacy?"reaction":"reactionFull")),legacy,{timeout:5500,polling:50});
      } catch(error) {
       if(error.name!=="TimeoutError") throw error;
       timeout=error;
      }
      const run=await page.evaluate(()=>({events:window.preview.events,clock:performance.timeOrigin,error:window.__error??null}));
      const reaction=run.events.find(e=>e.kind==="reaction");
      const full=run.events.find(e=>e.kind==="reactionFull");
      if(!reaction){
       // A request attempt counts even if the decoder or paint never arrives.
       if(!timeout&&!/^Error: (?:No proved neutral cut|first frame missed|decoded frame timeout for reaction|seek timeout reaction)/.test(run.error??""))throw Error("Missing composed frame: "+JSON.stringify(run));
       const status=run.error??"No first reaction frame within 5500 ms";
       rows.push({portrait:who,trial:trial+1,phase,variant,light:"day",status,setupAttempt:setup});
       console.log("TRIAL",engine,variant,who,trial+1,"NO_FRAME",status);
       break;
      }
      const requestEpoch=run.clock+reaction.requested;
      rows.push({portrait:who,trial:trial+1,phase,variant,light:"day",status:"painted",setupAttempt:setup,
       latencyMs:reaction.latencyMs,fullMs:legacy?reaction.latencyMs:full?.latencyMs,
       gateMs:reaction.gateAt-reaction.requested,seekMs:reaction.playAt-reaction.gateAt,
       decodeDrawMs:reaction.firstDraw-reaction.playAt,paintMs:reaction.painted-reaction.firstDraw,
       readyStateAtRequest:reaction.readyStateAtRequest,readyStateAtPlay:reaction.readyStateAtPlay,
       mediaTime:reaction.mediaTime,bridge:reaction.bridge,warmed:reaction.warmed,presentedPaused:reaction.presentedPaused??false,
       reactionRequestsBefore:requests.filter(t=>t<requestEpoch).length,
       reactionRequestsInWindow:requests.filter(t=>t>=requestEpoch&&t<=requestEpoch+reaction.latencyMs).length});
      console.log("TRIAL",engine,variant,who,trial+1,reaction.latencyMs.toFixed(1),Math.round(reaction.gateAt-reaction.requested));
      break;
     } catch(error) {
      // A load/seek failure before Reply is not a request attempt. A measured
      // request, including a failed legacy transition, is never retried.
      if(signalIssued||setup===3)throw error;
      console.log("SETUP_RETRY",engine,variant,who,trial+1,setup,String(error));
     } finally {
      // The measured request is the first reply of a fresh listening page.
      // Keep browser context/cache to avoid a new browser process per sample.
      await fs.writeFile(checkpoint,JSON.stringify(rows)+"\n");
      await page.close();
     }
     }
    }
   } finally { await c.close(); }
  }
 }
 if(!process.argv[4]&&rows.length!==100) throw Error("Incomplete bench");
 const keys=[...new Set(rows.flatMap(Object.keys))];
 const result={engine,version:browser.version(),device:"Playwright iPhone 13 profile",count:rows.length,summary:{}};
 for(const variant of ["before","after"]){
  const r=rows.filter(x=>x.variant===variant);
  result.summary[variant]={...Object.fromEntries(["latencyMs","fullMs","gateMs","seekMs","decodeDrawMs","paintMs"].map(k=>[k,stats(r,k)])),
   bridge:r.filter(x=>x.bridge).length,warmed:r.filter(x=>x.warmed).length,
   prePresented:r.filter(x=>x.presentedPaused).length,
   withNetwork:r.filter(x=>x.reactionRequestsInWindow).length,predecoded:r.filter(x=>x.readyStateAtRequest>=2).length,
   worst:r.filter(x=>x.status==="painted").sort((a,b)=>b.latencyMs-a.latencyMs)[0]};
 }
 await fs.writeFile(path.join(out,`reaction-${engine}.json`),JSON.stringify(result,null,2)+"\n");
 await fs.writeFile(path.join(out,`reaction-${engine}.csv`),keys.join(",")+"\n"+rows.map(row=>keys.map(k=>row[k]).join(",")).join("\n")+"\n");
 console.log(JSON.stringify(result));
}
try{
 if(mode==="bench50") {
  await bench50();
 }else for(const who of tasks){
  const page=await context.newPage();page.on("pageerror",e=>console.error(who,"pageerror",e.message));
  const light=process.env.IDLE_LIGHT==="night"?"night":"day";
  await page.goto(base+`?who=${who}&light=${light}&seed=17653`+(mode==="bench"?"&bench=1":"")+(mode==="bench"&&engine==="webkit"?"&framePhase=1":""));
  await page.waitForFunction(()=>window.preview?.ready,{},{timeout:6500});
  if(mode==="bench"){
   await page.getByText("Почати",{exact:true}).click();
   await page.waitForFunction(()=>window.__error||document.querySelector("#reply").disabled===false,{},{timeout:9000});
   if(await page.evaluate(()=>window.__error))throw Error(await page.evaluate(()=>window.__error));
   const phases=[1.36,8.52,25.72];
   for(const t of phases){
    await page.evaluate(t=>window.preview.phase(t),t);await page.waitForTimeout(100);
    await page.getByText("Репліка",{exact:true}).click();
    await page.evaluate(()=>window.preview.waitReply());
   }
   await page.waitForTimeout(120);
   const events=await page.evaluate(()=>window.preview.events.filter(e=>e.kind!=="reactionFull"));
   const ret={engine,version:browser.version(),device:"iPhone 13 profile",who,light,phases,events};
   if(events.length!==10)throw Error("Expected 10 paint events, got "+JSON.stringify(events));
   await fs.writeFile(path.join(out,`bench-${engine}-${who}.json`),JSON.stringify(ret,null,2)+"\n");
   console.log(who,events.map(e=>e.kind+":"+e.latencyMs.toFixed(1)).join(", "));
  }else if(mode==="sheet"){
   const {image,...rest}=await page.evaluate(()=>window.preview.sheet());
   await fs.writeFile(path.join(out,who+".png"),Buffer.from(image,"base64"));
   await fs.writeFile(path.join(out,who+"-sheet.json"),JSON.stringify(rest,null,2)+"\n");
   console.log(who,JSON.stringify(rest));
  }
  await page.close();
 }
}finally{await browser.close();await new Promise(r=>server.close(r));}
