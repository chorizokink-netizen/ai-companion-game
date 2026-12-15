export function endpoint(raw,path){
  const u=new URL(String(raw).trim());
  if(u.username||u.password||u.search||u.hash)throw new Error('Введи тільки базову адресу сервера.');
  if(u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)&&location.protocol!=='https:'))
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
export async function serverRequest(config,path,{method='GET',body,signal,timeout=5000}={}){
  const abort=new AbortController();
  const cancel=()=>abort.abort();
  if(signal?.aborted)cancel();else signal?.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(cancel,timeout);
  try{
    const response=await fetch(endpoint(config.url,path),{
      method,signal:abort.signal,cache:'no-store',credentials:'omit',redirect:'error',
      headers:{'X-Memory-Key':session(),...(body?{'Content-Type':'application/json'}:{}),...(config.token?{Authorization:'Bearer '+config.token}:{})},
      body:body?JSON.stringify(body):undefined
    });
    if(!response.ok)throw new Error('Companion API unavailable');
    return response.status===204?null:await response.json();
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
}
