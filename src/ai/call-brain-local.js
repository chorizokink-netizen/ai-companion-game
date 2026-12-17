import {CALL_BRAIN_BACKENDS,CALL_BRAIN_DOWNLOAD_MB,CALL_BRAIN_REVISION} from './call-brain-model.mjs';
export {CALL_BRAIN_DOWNLOAD_MB};

const listeners=new Set();
const consentKey='tykho-brain-consent:'+CALL_BRAIN_REVISION;
const selectedKey='tykho-brain-choice:'+CALL_BRAIN_REVISION;
let state='idle',warming,worker,task,id=0,coolingUntil=0,backend=null;
export function callBrainEnabled(){
  return typeof window==='object' && window.isSecureContext && typeof Worker==='function' &&
    typeof navigator.serviceWorker?.register==='function' && typeof navigator.storage?.estimate==='function' &&
    !window.Capacitor?.isNativePlatform?.();
}
export const callBrainStatus=()=>callBrainEnabled()?state:'unavailable';
export const callBrainBackend=()=>state==='ready'?backend:null;
function hasConsent(confirm){
  try{
    if(confirm)localStorage.setItem(consentKey,'accepted');
    return localStorage.getItem(consentKey)==='accepted';
  }catch{return false;}
}
export function subscribeCallBrain(listener){
  listeners.add(listener);
  return ()=>listeners.delete(listener);
}
function setState(next){
  if(state===next)return;
  state=next;
  for(const listener of listeners)listener(next);
}
function controllerWithin(ms=3000){
  const sw=navigator.serviceWorker;
  if(sw.controller)return Promise.resolve(sw.controller);
  return new Promise(resolve=>{
    const finish=()=>{clearTimeout(timer);sw.removeEventListener('controllerchange',finish);resolve(sw.controller)};
    const timer=setTimeout(finish,ms);
    sw.addEventListener('controllerchange',finish,{once:true});
    if(sw.controller)finish();
  });
}
function askCache(controller,kind,download){
  const revision=CALL_BRAIN_BACKENDS[kind].id;
  return new Promise(resolve=>{
    const channel=new MessageChannel();
    const done=ready=>{clearTimeout(timer);channel.port1.close();resolve(ready)};
    const timer=setTimeout(()=>done(false),download?490_000:15_000);
    channel.port1.onmessage=({data})=>done(data?.ready===true&&data?.revision===revision);
    try{controller.postMessage({type:'TYKHO_BRAIN_CACHE',revision,download},[channel.port2]);}
    catch{done(false)}
  });
}
function canDownload(wifiOnly){
  if(navigator.onLine===false)return false;
  const connection=navigator.connection;
  if(connection?.saveData)return false;
  // effectiveType (e.g. "4g") describes speed, not an unmetered connection.
  if(wifiOnly&&!['wifi','ethernet'].includes(connection?.type))return false;
  return true;
}
async function hasStorage(kind){
  try{
    const {quota,usage}=await navigator.storage.estimate();
    return Number.isFinite(quota)&&Number.isFinite(usage)&&quota-usage>=CALL_BRAIN_BACKENDS[kind].bytes*1.15+30_000_000;
  }catch{return false}
}
function endTask(output){
  if(!task)return;
  const job=task;task=null;
  clearTimeout(job.timer);clearTimeout(job.hardStop);
  job.signal?.removeEventListener('abort',job.abort);
  job.resolve(output);
}
function resetEngine(retry=8000){
  endTask(null);
  worker?.terminate();worker=undefined;backend=null;
  coolingUntil=performance.now()+retry;
  setState('idle');
}
function launch(kind){
  return new Promise(resolve=>{
    const ourWorker=new Worker(new URL('./call-brain-local.worker.js',import.meta.url),{type:'module',name:'tykho-call-brain'});
    worker=ourWorker;
    let loaded=false;
    const finish=ok=>{
      if(loaded)return;
      loaded=true;clearTimeout(timer);resolve(ok);
    };
    const fail=()=>{
      if(worker===ourWorker){resetEngine(30_000);setState('error');}
      finish(false);
    };
    const timer=setTimeout(fail,65_000);
    ourWorker.addEventListener('error',fail);
    ourWorker.addEventListener('messageerror',fail);
    ourWorker.onmessage=({data})=>{
      if(worker!==ourWorker)return;
      if(data?.type==='ready'){
        backend=data.device;setState('ready');finish(true);return;
      }
      if(data?.type==='load-error'){fail();return;}
      if(data?.job!==task?.job)return;
      if(data?.type==='done'){
        if(!task.cancelled&&data.metrics)performance.mark('tykho:local-brain-turn',{detail:data.metrics});
        endTask(task.cancelled||typeof data.text!=='string'?null:data.text);
      }
      else if(data?.type==='error')endTask(null);
    };
    ourWorker.postMessage({type:'load',kind,base:new URL(import.meta.env.BASE_URL,document.baseURI).href});
  }).catch(()=>{resetEngine(30_000);setState('error');return false});
}
function selectedBackend(value){
  try{
    if(value)localStorage.setItem(selectedKey,value);
    const cached=localStorage.getItem(selectedKey);
    return Object.hasOwn(CALL_BRAIN_BACKENDS,cached)?cached:null;
  }catch{return null;}
}
async function adapterAvailable(){
  let timer;
  try{
    if(!navigator.gpu)return false;
    return !!await Promise.race([
      navigator.gpu.requestAdapter({powerPreference:'low-power'}),
      new Promise(resolve=>{timer=setTimeout(resolve,1500,null)}),
    ]);
  }catch{return false;}finally{clearTimeout(timer)}
}
/** No automatic bytes until consent. Selecting a second format is explicit. */
export function warmCallBrain({allowDownload=false,wifiOnly=true,acceptedTerms=false,preferredBackend}={}){
  const confirm=acceptedTerms===true&&allowDownload&&!wifiOnly;
  if(!callBrainEnabled()||!hasConsent(confirm))return Promise.resolve(false);
  const forced=confirm&&Object.hasOwn(CALL_BRAIN_BACKENDS,preferredBackend)?preferredBackend:null;
  if(state==='ready'&&(!forced||backend===forced))return Promise.resolve(true);
  if(warming)return confirm?warming.then(ok=>ok&&(!forced||backend===forced)||warmCallBrain({
    allowDownload,wifiOnly,acceptedTerms,preferredBackend,
  })):warming;
  if(performance.now()<coolingUntil&&!forced)return Promise.resolve(false);
  if(forced&&worker&&backend!==forced)resetEngine(0);
  setState('loading');
  warming=(async()=>{
    const controller=await controllerWithin();
    if(!controller){setState('idle');return false}
    const gpu=forced==='wasm'?false:await adapterAvailable();
    const recorded=selectedBackend();
    const selected=forced??recorded??(gpu?'webgpu':'wasm');
    const order=forced?[forced]:(gpu?['webgpu','wasm']:['wasm']).sort((a,b)=>a===selected?-1:b===selected?1:0);
    const failed=new Set();
    for(const kind of order){
      if(await askCache(controller,kind,false)){
        if(await launch(kind))return true;
        failed.add(kind);
      }
    }
    // A previous explicit choice cannot trigger a second large download even
    // when the adapter changed or model initialization failed.
    const downloadable=(forced||!recorded||recorded===selected)&&order.includes(selected);
    if(failed.has(selected)||!downloadable||!allowDownload||!canDownload(wifiOnly)||!await hasStorage(selected)){
      if(state!=='error')setState('idle');return false;
    }
    selectedBackend(selected);
    if(!await askCache(controller,selected,true)){
      coolingUntil=performance.now()+30_000;setState('error');return false;
    }
    return launch(selected);
  })().catch(()=>{
    resetEngine(30_000);setState('error');return false;
  }).finally(()=>{warming=undefined});
  return warming;
}
/** Unavailable/busy/late inference yields null, so the existing scripted reply wins. */
export function generateCallBrain(messages,{signal,timeoutMs=4200}={}){
  if(!callBrainEnabled()||state!=='ready'||!worker||task||signal?.aborted)return Promise.resolve(null);
  return new Promise(resolve=>{
    const job=++id;
    const limit=Math.max(500,Math.min(16_000,timeoutMs));
    const timer=setTimeout(cancelCallBrain,limit);
    const abort=cancelCallBrain;
    task={job,resolve,timer,signal,abort};
    signal?.addEventListener('abort',abort,{once:true});
    try{worker.postMessage({type:'generate',job,messages,budgetMs:limit-500});}catch{endTask(null)}
  });
}
/** Interrupt this turn, keeping the cached weights. Nothing can reply after cancel. */
export function cancelCallBrain(){
  if(!task||task.cancelled)return;
  const job=task;
  job.cancelled=true;
  clearTimeout(job.timer);
  job.resolve(null);
  job.hardStop=setTimeout(()=>{if(task===job)resetEngine()},3500);
  try{worker?.postMessage({type:'cancel',job:job.job});}catch{resetEngine()}
}
// Do not keep a big inference session alive through a bfcache navigation.
if(typeof window==='object')window.addEventListener('pagehide',()=>{
  endTask(null);worker?.terminate();worker=undefined;setState('idle');
});
