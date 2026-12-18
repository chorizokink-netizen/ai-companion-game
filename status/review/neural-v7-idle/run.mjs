import http from "node:http";
import fs from "node:fs/promises";
import {createReadStream} from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {fileURLToPath} from "node:url";
const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(here,"../../..");
const req=createRequire(path.join(process.env.IDLE_PLAYWRIGHT_ROOT||root,"package.json"));
const {chromium,webkit,devices}=req("playwright");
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
 ...(engine==="chromium"?{channel:"chrome",args:["--autoplay-policy=no-user-gesture-required","--disable-background-timer-throttling","--use-angle=swiftshader","--enable-unsafe-swiftshader"]}:{})});
const context=await browser.newContext({...devices["iPhone 13"],defaultBrowserType:engine,acceptDownloads:false});
const tasks=process.argv[4]?[process.argv[4]]:ids;
const out=path.resolve(process.env.IDLE_TEMP||path.join(here,".local"));
await fs.mkdir(out,{recursive:true});
try{
 for(const who of tasks){
  const page=await context.newPage();page.on("pageerror",e=>console.error(who,"pageerror",e.message));
  const light=process.env.IDLE_LIGHT==="night"?"night":"day";
  await page.goto(base+`?who=${who}&light=${light}&seed=17653`+(mode==="bench"?"&bench=1":""));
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
   const events=await page.evaluate(()=>window.preview.events);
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
