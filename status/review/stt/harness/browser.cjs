// PLAYWRIGHT_MODULE=/.../node_modules/playwright node browser.cjs workDir [webkit]
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const crypto=require('node:crypto');
const os=require('node:os');
const {chromium,webkit,devices}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const [work,engine="chromium"]=process.argv.slice(2);
const variants=process.env.BENCH_VARIANT ? [process.env.BENCH_VARIANT] : ["tiny","base"];
const prompt="Тихо вдома. Міра, Марко, співбесіда, зачіска, субтитри, кімната, мікрофон, дзвінок, завтра, не спиться.";
const corpus=JSON.parse(fs.readFileSync(path.join(work,"fixture/corpus.json")));
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const server=http.createServer((req,res)=>{
   if(req.url==="/") {
      res.setHeader("Content-Type","text/html");
      res.end('<script src="/wasm/runtime.js"></script>');
      return;
   }
   if(!/^\/(?:wasm\/runtime\.(?:js|wasm)|models\/ggml-(?:tiny|base)-q5_1\.bin|fixture\/uk_ua_00[01][0-9]\.wav)$/.test(req.url)) {
      res.writeHead(404).end();return;
   }
   if(req.url.endsWith(".wasm")) res.setHeader("Content-Type","application/wasm");
   if(req.url.endsWith(".js")) res.setHeader("Content-Type","text/javascript");
   fs.createReadStream(path.join(work,req.url)).on("error",()=>res.writeHead(404).end()).pipe(res);
});
const browserPromise=engine==="webkit"?webkit.launch():chromium.launch({headless:true,
  ...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{}),
  args:["--no-sandbox","--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream","--autoplay-policy=no-user-gesture-required"]});
(async()=>{
   await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
   const origin="http://127.0.0.1:"+server.address().port;
   const browser=await browserPromise;
   try {
      const device=devices["iPhone 13"];
      const {defaultBrowserType,...profile}=device;
      const ctx=await browser.newContext({...profile,viewport:{width:390,height:844},locale:"uk-UA"});
      if(engine==="chromium") await ctx.grantPermissions(["microphone"]);
      const page=await ctx.newPage();
      const common={engine,browserVersion:browser.version(),
          profile:"Playwright iPhone 13 (390x844/touch/UA only, host CPU)",
          cpu:os.cpus()[0]?.model,source:"public FLEURS 20 clips; 10 clean, 10 mixed CC0 room tone",
      };
          for(const variant of variants) {
              await page.goto(origin);
              const model="/models/ggml-"+variant+"-q5_1.bin";
              const local=fs.readFileSync(path.join(work,model));
              const wasm=fs.readFileSync(path.join(work,"wasm/runtime.wasm"));
              const boot=await page.evaluate(async(name)=>{
                  let t=performance.now();
                  window.rt=await WhisperBench({print(){},printErr(){}});
                  const wasmInitMs=performance.now()-t;
                  t=performance.now();
                  const bytes=new Uint8Array(await (await fetch(name)).arrayBuffer());
                  const modelTransferMs=performance.now()-t;
                  t=performance.now();
                  rt.FS.writeFile("/model.bin",bytes);
                  if(!rt.ccall("load_model","number",["string"],["/model.bin"]))throw Error("Model failed");
                  return {wasmInitMs,modelTransferMs,modelLoadMs:performance.now()-t,crossOriginIsolated};
              },model);
              const results={...common,...boot,implementation:"Whisper.cpp WASM SIMD",threads:1,
                  model:path.basename(model),modelBytes:local.length,modelSha256:sha(local),
                  wasmBinaryBytes:wasm.length,wasmBinarySha256:sha(wasm),prompt,entries:[]};
              for (const {id,wav,condition,testWavSha256} of corpus.entries.slice(+(process.env.BENCH_START||0))) {
                  if(sha(fs.readFileSync(path.join(work,"fixture",wav)))!==testWavSha256)throw Error("Fixture mismatch");
                  const result=await page.evaluate(async({wav,prompt})=>{
                      const wave=await (await fetch("/fixture/"+wav)).arrayBuffer();
                      const d=new DataView(wave);
                      // mix-room.py writes vanilla mono/16kHz/16-bit PCM WAV.
                      if(d.getUint32(36)!==0x64617461||d.getUint16(22,true)!==1||
                          d.getUint32(24,true)!==16000||d.getUint16(34,true)!==16)throw Error("Unexpected WAV header");
                      const samples=d.getUint32(40,true)/2;
                      const ptr=rt._malloc(samples*4);
                      try {
                        for(let i=0;i<samples;i++)rt.HEAPF32[ptr/4+i]=d.getInt16(44+2*i,true)/32768;
                        const start=performance.now();
                        const out=rt.ccall("transcribe","number",["number","number","string"],[ptr,samples,prompt]);
                        if(!out)throw Error("Inference error");
                        const text=rt.UTF8ToString(out).trim();
                        return {text,outcome:text?"ok":"no-match",ms:+(performance.now()-start).toFixed(3)};
                      } finally {rt._free(ptr)}
                  },{wav,prompt});
                  results.entries.push({id,condition,...result});
                  console.log(JSON.stringify({variant,id,...result}));
              }
              fs.writeFileSync(path.join(work,engine+"-"+variant+(process.env.BENCH_START?"-second":"")+".json"),JSON.stringify(results,null,2)+"\n");
          }
   } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>server.close());
