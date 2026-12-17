const {createServer}=require('node:http');
const {promises:fs,createReadStream}=require('node:fs');
const path=require('node:path');
const {webkit,chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=process.env.BRAIN_BENCH_BASE||path.resolve(__dirname,'../../..');
const prompts=require('./prompts.json');
const read=pathname=>fs.readFile(path.join(root,pathname),'utf8');
const models=require('node:fs').readFileSync(path.join(root,'models.tsv'),'utf8').trim().split('\n').map(l=>l.split('\t'));
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.wasm':'application/wasm','.gguf':'application/octet-stream'};
const server=createServer(async(req,res)=>{
  try{
    const pathname=new URL(req.url,'http://127.0.0.1').pathname;
    if(pathname==='/'){res.writeHead(200,{'content-type':mime['.html']}).end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Benchmark</title><input type="file" id="weight">');return;}
    if(!/^\/(?:engine-wasm\/(?:package\/esm\/(?:[.\w/-]+))|engine-wasm-compat\/package\/wasm\/wllama.wasm|blobs\/[a-z\d-]+\.gguf)$/.test(pathname)||pathname.includes('..')){res.writeHead(404).end();return;}
    const file=path.join(root,pathname.slice(1)); const {size}=await fs.stat(file);
    const headers={'content-type':mime[path.extname(file)]||'application/octet-stream','accept-ranges':'bytes','cache-control':'max-age=3600'};
    const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');
    const start=range?+range[1]:0,end=range&&range[2]?+range[2]:size-1;
    if(start>end||end>=size){res.writeHead(416,{'content-range':`bytes */${size}`}).end();return;}
    if(range)headers['content-range']=`bytes ${start}-${end}/${size}`;
    res.writeHead(range?206:200,{...headers,'content-length':end-start+1});if(req.method==='HEAD'){res.end();return;}
    const stream=createReadStream(file,{start,end}); stream.on('error',()=>res.destroy()); res.on('close',()=>stream.destroy()); stream.pipe(res);
  }catch{res.writeHead(404).end()}
});
function messages(p){
  const tone=p.cast==='Міра'?"М'яка й уважна.":"Спокійний і з легким гумором.";
  const context=p.memory?" Відоме з пам'яті: "+p.memory:'';
  return [{role:'system',content:`Ти ${p.cast}, ШІ-співрозмовник у відеодзвінку. ${tone} Відповідай природною українською мовою, тепло й прямо, від одного до трьох коротких речень. Не описуй дій, не вигадуй власного реального життя. Якщо людина прощається, попрощайся.${context}`},
    ...(p.history||[]).map(([role,content])=>({role,content})),{role:'user',content:p.user}];
}
(async()=>{
  await new Promise(r=>server.listen(Number(process.env.BRAIN_PORT)||0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+server.address().port;
  const engine=process.env.BRAIN_BROWSER==='chromium'?'chromium':'webkit';
  const launch=engine==='webkit'?webkit:chromium;
  const useGPU=process.env.BRAIN_WEBGPU==='1';
  const browser=await launch.launch(engine==='chromium'&&useGPU?{args:['--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-features=Vulkan']}:{});
  try{
    const profile={...devices['iPhone 13'], locale:'uk-UA'};
    delete profile.defaultBrowserType;
    const ids=process.argv.slice(2);
    for(const [id,repo,rev,file,bytes] of (ids.length?ids.map(id=>models.find(m=>m[0]===id)):models)){
      const page=await browser.newPage(profile);
      try{
        await page.goto(url);
        page.on('console',m=>{ if(m.type()==='error') console.error('BROWSER',m.text()); });
        const capabilities=await page.evaluate(async()=>{
          let adapter=false, adapterInfo=null, gpuError=null;
          try{
            const a=await Promise.race([navigator.gpu?.requestAdapter(),new Promise(r=>setTimeout(()=>r(null),3000))]);
            adapter=!!a;
            if(a)adapterInfo=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,a.info?.[k]]));
          }catch(error){gpuError=String(error)}
          return {ua:navigator.userAgent,screen:[innerWidth,innerHeight],gpu:!!navigator.gpu,adapter,adapterInfo,gpuError,isolated:crossOriginIsolated,simdRelaxed:typeof WebAssembly.Suspending,opfs:typeof navigator.storage?.getDirectory==='function'};
        });
        console.log('PROBE',engine,id,JSON.stringify(capabilities));
        const name=useGPU?'webgpu':'wasm';
        const localBlob=process.env.BRAIN_BLOB==='1';
        const payload={id,repo,revision:rev,bytes:+bytes,profile:'Linux '+engine+' Playwright iPhone 13; no physical phone',requested:name,capabilities,rows:[]};
        const output=path.join(__dirname,`${name}-${engine}-${id}${localBlob?'-blob':''}.json`);
        const write=()=>fs.writeFile(output,JSON.stringify(payload,null,2)+'\n');
        if(useGPU&&!capabilities.adapter){payload.error='No WebGPU adapter';await write();continue;}
        try{
          if(localBlob) await page.setInputFiles('#weight',path.join(root,'blobs',id+'.gguf'));
          payload.runtime=await page.evaluate(async({id,useGPU,localBlob})=>{
            const {Wllama}=await import('/engine-wasm/package/esm/index.js');
            const w=new Wllama({default:location.origin+'/engine-wasm/package/esm/wasm/wllama.wasm'},localBlob?{cacheManager:Object.freeze({})}:{});
            w.setCompat({wasm:location.origin+'/engine-wasm-compat/package/wasm/wllama.wasm'});
            const start=performance.now();
            const options={n_ctx:768,n_threads:1,n_gpu_layers:useGPU?99:0,n_parallel:1};
            if(localBlob) await w.loadModel([document.querySelector('#weight').files[0]],options);
            else await w.loadModelFromUrl(location.origin+'/blobs/'+id+'.gguf',options);
            window.benchEngine=w;
            return {load_ms:Math.round(performance.now()-start),version:Wllama.getLibllamaVersion(),wllamaWebGPU:w.isSupportWebGPU()};
          },{id,useGPU,localBlob});
          console.log('LOAD',engine,id,JSON.stringify(payload.runtime)); await write();
          for(const prompt of prompts.slice(0,Number(process.env.BRAIN_LIMIT)||15)){
            const row=await page.evaluate(async({id,messages})=>{
              const w=window.benchEngine;
              const begin=performance.now();
              const stream=await w.createChatCompletion({messages,stream:true,max_tokens:64,temperature:0,seed:44,cache_prompt:false,timings_per_token:true,chat_template_kwargs:{enable_thinking:false}});
              let first=null,last=null,answer='',timings={},tokens=null,chunks=0;
              for await(const part of stream){
                if(part.timings)timings=part.timings;
                if(part.usage)tokens=part.usage.completion_tokens;
                const text=part.choices?.[0]?.delta?.content;
                if(text){last=performance.now();first??=last;answer+=text;chunks++;}
              }
              return {id,answer,ttft_ms:first===null?null:Math.round(first-begin),elapsed_ms:Math.round(performance.now()-begin),tokens:tokens??timings.predicted_n??null,tokens_sec:timings.predicted_per_second??(tokens&&last>first?(tokens-1)*1000/(last-first):null),chunks,timings};
            },{id:prompt.id,messages:messages(prompt)});
            payload.rows.push(row); console.log('TURN',engine,id,JSON.stringify(row));await write();
          }
        }catch(e){payload.error=String(e); console.error('FAIL',engine,id,String(e));await write();}
      }finally{await page.close();}
    }
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
