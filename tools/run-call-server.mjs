import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createInterface} from 'node:readline';

const site='https://chorizokink-netizen.github.io/ai-companion-game/';
const origin=new URL(site).origin;
const model='gemma3:1b';
const root=fileURLToPath(new URL('../',import.meta.url));
const qa=process.env.QUIET_CALL_QA==='1';
const active=new Set();
let cleanPromise;
const stop=new AbortController();
const abort=()=>stop.abort();
for(const name of ['SIGINT','SIGTERM','SIGHUP'])process.on(name,abort);
const wait=ms=>delay(ms,undefined,{signal:stop.signal});
const need=name=>{const val=process.env[name];if(!val)throw Error('Missing setup: '+name);return val};
const output=(child,label)=>{for(const stream of [child.stdout,child.stderr])if(stream)
  createInterface({input:stream}).on('line',line=>{if(!qa&&process.env.QUIET_CALL_VERBOSE==='1')console.error('['+label+'] '+line)})};
function start(exe,args,label,env=process.env,{silent=false,input='ignore'}={}) {
  const child=spawn(exe,args,{cwd:root,env,stdio:[input,'pipe','pipe'],windowsHide:true});
  active.add(child);
  child.ready=new Promise((res,rej)=>{child.once('spawn',res);child.once('error',rej)});
  child.exited=new Promise(res=>{child.once('exit',(code,signal)=>res({code,signal}));child.once('error',err=>res({code:-1,err}))});
  child.exited.then(()=>active.delete(child));
  if(!silent)output(child,label);
  return child;
}
function ensureRunning(child,label) {
  if(child.exitCode!==null||child.signalCode!==null)throw Error(label+' exited before setup finished');
}
async function cleanup(folder) {
  if(!cleanPromise)cleanPromise=(async()=>{
    const jobs=[...active];
    for(const child of jobs.reverse())child.kill();
    await Promise.race([Promise.all(jobs.map(x=>x.exited)),delay(2500)]);
    for(const child of active)child.kill('SIGKILL');
    if(folder)await rm(folder,{recursive:true,force:true,maxRetries:4}).catch(()=>{});
  })();
  return cleanPromise;
}
async function freePort(){
  const server=createServer();
  await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)});
  const port=server.address().port;
  await new Promise((res,rej)=>server.close(e=>e?rej(e):res()));
  return port;
}
const req=(url,options={},timeout=1800)=>fetch(url,{...options,signal:AbortSignal.any([stop.signal,AbortSignal.timeout(timeout)])});
const good=async url=>(await req(url).catch(()=>null))?.ok===true;
async function until(label,fn,ms){
  const end=Date.now()+ms;
  while(Date.now()<end&&!stop.signal.aborted){
    if(await fn())return true;
    await wait(350);
  }
  throw Error('Timed out: '+label);
}
function validatedTunnel(val) {
  try {
    const u=new URL(val);
    return u.protocol==='https:'&&/^[a-z0-9][a-z0-9-]*\.trycloudflare\.com$/i.test(u.hostname)
      &&u.origin===val&&!u.username&&!u.password?u.origin:null;
  }catch{return null}
}
function displayLink(tunnel,token) {
  return site+'#'+new URLSearchParams({callServer:tunnel,callToken:token});
}
async function qr(python,link) {
  const script="import colorama, qrcode, sys; colorama.just_fix_windows_console(); from qrcode.constants import ERROR_CORRECT_L; q=qrcode.QRCode(error_correction=ERROR_CORRECT_L,border=4); q.add_data(sys.stdin.read()); q.make(fit=True); q.print_ascii(invert=True,tty=sys.stdout.isatty())";
  const child=spawn(python,['-c',script],{cwd:root,windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'},stdio:['pipe','inherit','inherit']});
  child.stdin.end(link);
  await new Promise((ok,no)=>{
    child.once('error',no);
    child.once('exit',code=>code===0?ok():no(Error('QR display failed')));
  });
}
let temp,secret='',tunnelAddress='';
try{
  const ollamaExe=need('QUIET_CALL_OLLAMA_EXE');
  const python=need('QUIET_CALL_PYTHON_EXE');
  const voice=need('QUIET_CALL_PIPER_MODEL');
  const cloudExe=need('QUIET_CALL_CLOUDFLARED_EXE');
  temp=await mkdtemp(join(tmpdir(),'QuietHomeCall-'));
  const config=join(temp,'empty-cloudflared.yml');
  await writeFile(config,'{}\n',{flag:'wx'});
  let ollamaUrl='http://127.0.0.1:11434';
  let ollamaHost;
  if(process.env.QUIET_CALL_OLLAMA_MODELS||!await good(ollamaUrl+'/api/version')){
    ollamaUrl='http://127.0.0.1:'+await freePort();
    ollamaHost=start(ollamaExe,['serve'],'Ollama',{...process.env,OLLAMA_HOST:new URL(ollamaUrl).host,
      ...(process.env.QUIET_CALL_OLLAMA_MODELS?{OLLAMA_MODELS:process.env.QUIET_CALL_OLLAMA_MODELS}:{})});
    await ollamaHost.ready;
    await until('local Ollama',async()=>{ensureRunning(ollamaHost,'Ollama');return good(ollamaUrl+'/api/version')},35000);
  }
  const pullEnv={...process.env,OLLAMA_HOST:new URL(ollamaUrl).host};
  const tags=await (await req(ollamaUrl+'/api/tags')).json();
  if(!tags.models?.some(m=>m.name===model||m.model===model)){
    if(!qa)console.log('Downloading Gemma 3 1B on first run...');
    const pull=start(ollamaExe,['pull',model],'Gemma',pullEnv);
    await pull.ready;
    if((await pull.exited).code!==0)throw Error('Ollama could not download '+model);
  }
  if(!qa)console.log('Warming up Gemma and Piper...');
  const warmed=await req(ollamaUrl+'/api/chat',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({model,stream:false,keep_alive:'20m',options:{num_ctx:1024,num_predict:1},
      messages:[{role:'user',content:'Привіт!'}]})},75000);
  if(!warmed.ok)throw Error('Gemma warmup failed: HTTP '+warmed.status);
  await warmed.json();
  const token=secret=randomBytes(32).toString('base64url');
  const port=await freePort();
  const local='http://127.0.0.1:'+port;
  const server=start(process.execPath,['server/index.mjs'],'call server',{
    ...process.env,PORT:String(port),PROVIDER:'ollama',ALLOWED_ORIGINS:origin,OLLAMA_URL:ollamaUrl,
    CALL_TUNNEL_TOKEN:token,CALL_PROVIDER:'ollama',CALL_OLLAMA_MODEL:model,CALL_OLLAMA_WARMUP:'0',
    CALL_TTS:'piper',PIPER_PYTHON:python,PIPER_MODEL:voice,
  });
  await server.ready;
  const health={'authorization':'Bearer '+token,'origin':origin};
  async function ready(base){
    const res=await req(base+'/api/call/health',{headers:health},3500).catch(()=>null);
    if(!res?.ok)return false;
    const h=await res.json().catch(()=>({}));
    return h.ok===true&&h.piperReady===true&&h.transport==='websocket';
  }
  await until('protected Piper health',async()=>{ensureRunning(server,'Call server');return ready(local)},60000);
  // Prime the real prompt, local model options and Piper before showing the QR.
  // This is a fixed synthetic turn, held in memory and never sent to Cloudflare.
  const rehearsal=await req(local+'/api/call/turn',{method:'POST',
    headers:{...health,'content-type':'application/json'},
    body:JSON.stringify({message:'Я повернулася з прогулянки. Як минув твій день?',
      language:'uk',adultConfirmed:true,companion:{gender:'female'},remember:false})},22000);
  if(!rehearsal.ok)throw Error('Local call warmup failed: HTTP '+rehearsal.status);
  const primer=(await rehearsal.text()).trim().split('\n').map(line=>JSON.parse(line));
  if(!primer.some(e=>e.type==='audio'&&e.engine==='piper'&&e.audio?.base64))throw Error('Local Piper warmup produced no WAV.');
  if(!primer.some(e=>e.type==='done'&&e.mode==='live')&&!qa)console.warn('Gemma warmed up in fallback mode; the first real turn may be slower.');
  // A distinct empty config avoids touching the user's existing Cloudflare configuration.
  const cloud=start(cloudExe,['tunnel','--config',config,'--no-autoupdate','--url',local],
    'Cloudflare',process.env,{silent:true});
  let tunnel;
  for(const stream of [cloud.stdout,cloud.stderr])createInterface({input:stream}).on('line',line=>{
    const found=line.match(/https:\/\/[a-z0-9][a-z0-9-]*\.trycloudflare\.com/i)?.[0];
    if(found)tunnel=validatedTunnel(found)||tunnel;
    if(process.env.QUIET_CALL_VERBOSE==='1')console.error(line.replace(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/ig,'[tunnel]'));
  });
  await cloud.ready;
  await until('Cloudflare Quick Tunnel',async()=>{ensureRunning(cloud,'Cloudflare Tunnel');return Boolean(tunnel)},60000);
  await until('public HTTPS health',async()=>{ensureRunning(cloud,'Cloudflare Tunnel');return ready(tunnel)},60000);
  tunnelAddress=tunnel;
  const link=displayLink(tunnel,token);
  if(qa){
    // Developer acceptance tests use synthetic text and close both processes upon completion.
    const {verify}=await import(pathToFileURL(need('QUIET_CALL_QA_SCRIPT')).href);
    await verify({tunnel,local,link,token,origin,site});
  }else{
    console.log('\nАДРЕСА СЕРВЕРА: '+tunnel.toUpperCase());
    console.log('ПОСИЛАННЯ ДЛЯ IPHONE (ПРИВАТНЕ):\n'+link+'\n');
    try{await qr(python,link)}catch(e){console.error(e.message+'; відкрийте посилання вручну.')}
    console.log('\nНе закривайте це вікно. Щоб вимкнути сервер, натисніть Ctrl+C.');
    const gone=await Promise.race([server.exited.then(()=> 'Call server'),cloud.exited.then(()=> 'Cloudflare Tunnel'),
      new Promise(resolve=>stop.signal.addEventListener('abort',()=>resolve(null),{once:true}))]);
    if(gone!==null&&!stop.signal.aborted)throw Error(gone+' stopped; open the launcher again and scan the new QR.');
  }
}catch(e){
  if(!stop.signal.aborted){let message=String(e?.message||e); if(secret)message=message.replaceAll(secret,'[pairing key]'); if(tunnelAddress)message=message.replaceAll(tunnelAddress,'[tunnel]'); console.error(message);process.exitCode=1}
}finally{
  await cleanup(temp);
}
