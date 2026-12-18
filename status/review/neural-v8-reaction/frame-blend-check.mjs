import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../../..");
const req=createRequire(path.join(process.env.IDLE_PLAYWRIGHT_ROOT||root,"package.json"));
const {chromium,webkit,devices}=req(process.env.IDLE_PLAYWRIGHT_MODULE||"playwright");
const engine=process.argv[2]||"chromium";
const server=http.createServer(async(req,res)=>{
 if(req.url==="/")return res.writeHead(200,{"Content-Type":"text/html"}).end('<!doctype html><title>Composited reaction frame</title><div id="probe" style="position:relative;isolation:isolate;width:64px;height:64px"></div>');
 if(/^\/neural-idle-(reaction-layers|compositor)\.mjs$/.test(req.url))return res.writeHead(200,{"Content-Type":"text/javascript"}).end(await fs.readFile(path.join(root,"src/ai",req.url.slice(1))));
 return res.writeHead(404).end();
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
let browser;
try{
 browser=await (engine==="webkit"?webkit:chromium).launch({headless:true,
  ...(engine==="chromium"?{...(process.env.IDLE_CHROMIUM_PATH?{executablePath:process.env.IDLE_CHROMIUM_PATH}:{channel:"chrome"}),args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]}:(process.env.IDLE_WEBKIT_PATH?{executablePath:process.env.IDLE_WEBKIT_PATH}:{}))});
 const page=await browser.newPage({...devices["iPhone 13"],defaultBrowserType:engine,viewport:{width:390,height:844},deviceScaleFactor:1});
 await page.goto(`http://127.0.0.1:${server.address().port}/`);
 await page.evaluate(async()=>{
  const {makeIdleReactionLayers}=await import("/neural-idle-reaction-layers.mjs");
  const sample=color=>{
   const c=document.createElement("canvas"); c.width=c.height=64;
   Object.defineProperty(c,"readyState",{value:4});
   const ctx=c.getContext("2d"); ctx.fillStyle=color; ctx.fillRect(0,0,64,64); return c;
  };
  const neutral={rollDeg:0,headX:0,shoulderY:0,gazeX:0,gazeY:0};
  const source=sample("rgb(25,75,125)"),dest=sample("rgb(225,175,25)");
  const root=document.querySelector("#probe"),canvas=document.createElement("canvas");canvas.width=canvas.height=64;
  for(const x of [canvas,dest]){x.style.cssText="position:absolute;inset:0";root.append(x);}
  Object.defineProperty(dest,"videoWidth",{value:64});
  const c=makeIdleReactionLayers(canvas,dest,{pivot:[.5,.5],faceR:[.3,.3],left:[.4,.4],right:[.6,.4],eyeRX:.08,eyeRY:.08,chinY:.65});
  window.probe={start:()=>c.draw(source,neutral),blend:()=>c.holdOutgoing()&&c.draw(dest,neutral,0,.24),finish:()=>c.draw(dest,neutral,0,1),return:()=>c.draw(source,neutral)};
 });
 const out={engine,version:browser.version()};
 for(const [phase,key] of [["start","before"],["blend","transition"],["finish","after"],["return","again"]]){
  assert.equal(await page.evaluate(p=>window.probe[p](),phase),true);
  const bytes=await page.locator("#probe").screenshot({scale:"css"});
  out[key]=await page.evaluate(async bytes=>{
   const img=new Image(); img.src="data:image/png;base64,"+bytes; await img.decode();
   const c=document.createElement("canvas"),x=c.getContext("2d");x.drawImage(img,0,0);return [...x.getImageData(img.width/2,img.height/2,1,1).data];
  },bytes.toString("base64"));
 }
 assert.deepEqual(out.before,[25,75,125,255]);assert.deepEqual(out.after,[225,175,25,255]);assert.deepEqual(out.again,out.before);
 for(let i=0;i<4;i++)assert.ok(Math.abs(out.transition[i]-Math.round(out.before[i]*.76+out.after[i]*.24))<=2,JSON.stringify(out));
 console.log(JSON.stringify(out));
}finally{await browser?.close();await new Promise(r=>server.close(r));}
