import {isAndroidApp,nativePlugin} from './platform.js';

export function endpoint(raw,path){
  const u=new URL(String(raw).trim());
  if(u.username||u.password||u.search||u.hash)throw new Error('Введи тільки базову адресу сервера.');
  const localHttp=u.protocol==='http:'&&(isAndroidApp()
    ?u.hostname==='127.0.0.1'
    :['localhost','127.0.0.1','[::1]'].includes(u.hostname)&&location.protocol!=='https:');
  if(u.protocol!=='https:'&&!localHttp)
    throw new Error('Для телефона потрібна HTTPS-адреса тунелю.');
  return u.origin+u.pathname.replace(/\/+$/,'')+path;
}
const slot='tykho:companion-session';
let volatileSession;
export function session(){
  try{
    const previous=localStorage.getItem(slot);
    if(/^[a-f0-9]{64}$/.test(previous??''))return previous;
  }catch{}
  volatileSession??=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
  try{localStorage.setItem(slot,volatileSession)}catch{}
  return volatileSession;
}
function bounded(promise, signal){
  if(signal.aborted)return Promise.reject(signal.reason);
  return new Promise((resolve,reject)=>{
    const cancel=()=>reject(signal.reason);
    signal.addEventListener('abort',cancel,{once:true});
    Promise.resolve(promise).then(
      value=>{signal.removeEventListener('abort',cancel);resolve(value)},
      error=>{signal.removeEventListener('abort',cancel);reject(error)}
    );
  });
}

export async function serverRequest(config,path,{method='GET',body,signal,timeout=5000}={}){
  const abort=new AbortController();
  const cancel=()=>abort.abort();
  if(signal?.aborted)cancel();else signal?.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(cancel,timeout);
  try{
    if(abort.signal.aborted)throw abort.signal.reason;
    const url=endpoint(config.url,path);
    const headers={'X-Memory-Key':session(),...(body?{'Content-Type':'application/json'}:{}),...(config.token?{Authorization:'Bearer '+config.token}:{})};
    const http=nativePlugin('CapacitorHttp');
    if(http?.request){
      // Capacitor 8's fetch patch drops AbortSignal and redirect/timeout
      // options on writes. Use the actual Android bridge and bound our wait.
      const native=await bounded(http.request({
        url,method,headers,data:body,responseType:'json',disableRedirects:true,
        connectTimeout:Math.min(timeout,8000),readTimeout:timeout
      }),abort.signal);
      if(native.status<200||native.status>=300)throw new Error('Companion API unavailable');
      if(native.status===204)return null;
      return typeof native.data==='string'?JSON.parse(native.data):native.data;
    }
    const response=await fetch(url,{
      method,signal:abort.signal,cache:'no-store',credentials:'omit',redirect:'error',
      headers,body:body?JSON.stringify(body):undefined
    });
    if(!response.ok)throw new Error('Companion API unavailable');
    return response.status===204?null:await response.json();
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
}
