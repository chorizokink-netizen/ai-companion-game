import http from 'node:http';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,readdir,writeFile,mkdir} from 'node:fs/promises';
import {extname,join,resolve} from 'node:path';
import {chromium,webkit,devices} from 'playwright';

const root=resolve(process.env.LIPSYNC_V3_DIST??'dist');
const folder=(await readdir(join(root,'video-mode'))).filter(x=>/^media-r6-v3-[a-f0-9]{16}$/.test(x));
assert.equal(folder.length,1,'Exact dist must have one verified speech release');
const revision=folder[0],prefix='/ai-companion-game/';
const sha=b=>createHash('sha256').update(b).digest('hex');
const browserKind=process.env.LIPSYNC_V3_BROWSER??'webkit';
const browserPath=process.env.LIPSYNC_V3_BROWSER_PATH;
const output=resolve(process.env.LIPSYNC_V3_OUT??'artifacts/lipsync-v3-'+browserKind);
const cases=[
  ['iPhone 13','mira-1'],['iPhone 13','mira-2'],['iPhone 13','marko-1'],
  ['iPhone SE','mira-3'],['iPhone SE','marko-2'],['iPhone SE','marko-3'],
];
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css',
  '.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.glb':'model/gltf-binary',
  '.mp4':'video/mp4','.m4a':'audio/mp4','.wav':'audio/wav','.wasm':'application/wasm','.onnx':'application/octet-stream'};
const filename=(id,clip)=>clip+'-'+id;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let unavailable='';
const server=http.createServer(async(req,res)=>{
  try{
    const p=new URL(req.url,'http://127.0.0.1').pathname;
    if(!p.startsWith(prefix)||p.includes('%'))return res.writeHead(404).end();
    const relative=p.slice(prefix.length)+(p.endsWith('/')?'index.html':'');
    const full=resolve(root,relative);
    if(!full.startsWith(root+'/')&&!full.startsWith(root+'\\'))return res.writeHead(404).end();
    if(unavailable&&p===unavailable)return res.writeHead(503).end();
    const body=await readFile(full);
    res.writeHead(200,{'content-type':types[extname(relative)]??'application/octet-stream'}).end(body);
  }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base=process.env.LIPSYNC_V3_URL??'http://127.0.0.1:'+server.address().port+prefix;
const remote=Boolean(process.env.LIPSYNC_V3_URL);
const args=browserKind==='chromium'?['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']:undefined;
let browser;
const results=[];
try{
  assert.ok(['chromium','webkit'].includes(browserKind));
  browser=await ({chromium,webkit}[browserKind]).launch({args,executablePath:browserPath,headless:true});
  await mkdir(output,{recursive:true});
  async function run(device,id,badAudio=false){
    const gender=id.startsWith('mira')?'female':'male';
    const words=gender==='female'?'Я втомилася.':'Я втомився.';
    const clip='rich-'+(gender==='female'?'mira':'marko')+'-tired-01';
    const home='video-mode/'+revision+'/'+id+'/';
    const manifestFile=join(root,home,'speech.json');
    const manifest=JSON.parse(await readFile(manifestFile,'utf8'));
    const integrity=manifest.rows.find(x=>x[0]===clip);
    assert.ok(integrity,'selected clip available for '+id);
    const [,file,vb,vs,ab,as]=integrity, audio=file.replace(/\.mp4$/,'.m4a');
    const context=await browser.newContext({...devices[device],locale:'uk-UA'});
    const errors=[],network=[],responseBodies=new Map();
    try{
      await context.addInitScript(({id,gender})=>{
        Date.prototype.getHours=()=>12;
        if(location.pathname.endsWith('/video-mode/')){
          // This check uses the real typed submission; no microphone input.
          class Mic {start(){this.onstart?.();}abort(){}}
          Object.defineProperty(globalThis,'SpeechRecognition',{value:Mic});
          Object.defineProperty(globalThis,'webkitSpeechRecognition',{value:Mic});
        }else{
          localStorage.setItem('tykho:age','true');
          localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
          localStorage.setItem('tykho:call-video-v1',JSON.stringify({enabled:true,faces:{[gender]:id}}));
        }
      },{id,gender});
      const page=await context.newPage();
      page.on('pageerror',err=>errors.push(String(err)));
      page.on('request',req=>network.push(new URL(req.url()).pathname));
      page.on('response',resp=>{
        const path=new URL(resp.url()).pathname;
        if(path.includes('/'+revision+'/')&&(path.endsWith('.m4a')||path.endsWith('.mp4')||path.endsWith('speech.json')))
          responseBodies.set(path,resp.body().then(b=>({n:b.length,h:sha(b),status:resp.status()})).catch(()=>({status:resp.status()})));
      });
      if(badAudio)unavailable=prefix+home+audio;
      await page.goto(base+'?video=1&call-review=1',{waitUntil:'domcontentloaded',timeout:45_000});
      const f=page.frameLocator('iframe[data-call-video-frame]'),c=f.locator('#call');
      const answer=f.getByRole('button',{name:'Відповісти'});
      await answer.waitFor({timeout:25_000});
      assert.equal(network.some(x=>x.includes('/'+revision+'/')),false,'No V3 requests before answer');
      await answer.tap();
      await f.locator('#call[data-first-frame][data-audio=idle][data-clip=listen]').waitFor({timeout:35_000});
      const metadataPath=prefix+home+'speech.json';
      for(let until=Date.now()+10_000;!responseBodies.has(metadataPath)&&Date.now()<until;)await pause(50);
      const meta=await responseBodies.get(metadataPath);
      assert.equal(meta?.h,sha(await readFile(manifestFile)),'exact compiled metadata loaded');
      // Ensure the production app has consumed the validated response.
      await pause(125);
      await f.locator('#surface').tap();
      await f.getByRole('button',{name:'Написати',exact:true}).tap();
      await f.getByRole('textbox',{name:'Твоя репліка'}).fill(words);
      await f.getByRole('button',{name:'Надіслати',exact:true}).tap();
      const expected=badAudio?'r5':'v3';
      const speaking=f.locator('#call[data-clip="'+clip+'"][data-audio=playing][data-speech-revision='+expected+']');
      await speaking.waitFor({timeout:20_000});
      const pixels=await f.locator('.film[data-front=true]').first().evaluate(v=>[v.videoWidth,v.videoHeight]);
      assert.deepEqual(pixels,[720,1280]);
      const videoReceipt=await responseBodies.get(prefix+home+file);
      const audioReceipt=await responseBodies.get(prefix+home+audio);
      assert.deepEqual(videoReceipt,{n:vb,h:vs,status:200});
      if(badAudio){
        assert.equal(audioReceipt?.status,503);
        assert.ok(network.some(x=>x.endsWith('/media-r5/neural-packs/v4/'+id+'/'+audio)));
      }else assert.deepEqual(audioReceipt,{n:ab,h:as,status:200});
      await page.screenshot({path:join(output,filename(id,badAudio?'fallback':'verified')+'.png'),scale:'css'});
      await f.locator('#call[data-audio=idle][data-clip=listen]').waitFor({timeout:20_000});
      assert.equal(await c.getAttribute('data-screen'),'active');
      assert.deepEqual(errors,[]);
      results.push({device,id,clip,expected,pixels,video:videoReceipt,audio:audioReceipt,returnedToListen:true});
    }finally{unavailable='';await context.close();}
  }
  for(const [device,id] of cases)await run(device,id);
  if(!remote){
    await run('iPhone 13','mira-2',true);
    await run('iPhone SE','marko-3',true);
  }
  const receipt={browser:browserKind,version:browser.version(),physicalDevice:false,base,release:revision,results};
  await writeFile(join(output,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
  console.log(JSON.stringify(receipt));
}finally{await browser?.close();server.close();}
