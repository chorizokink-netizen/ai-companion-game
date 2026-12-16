import {endpoint} from './server.js';

export function normaliseCallUrl(raw){
 const value=String(raw??'').trim();
 if(!value)return '';
 const url=new URL(value);
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.origin==='null')throw Error('Call server must use HTTPS');
 return url.origin+url.pathname.replace(/\/+$/,'');
}

export async function checkCallServer(config,{signal,fetchImpl=fetch}={}){
 const timeout=AbortSignal.timeout(5000);
 const cancel=signal?AbortSignal.any([signal,timeout]):timeout;
 const response=await fetchImpl(endpoint(normaliseCallUrl(config.url),'/api/health'),{
   cache:'no-store',credentials:'omit',redirect:'error',signal:cancel,
   headers:config.token?{Authorization:'Bearer '+config.token}:{}
 });
 if(!response.ok){await response.body?.cancel();throw Error('Call server unavailable')}
 const result=await response.json();
 if(result?.ok!==true||!['demo','live'].includes(result.mode))throw Error('Unknown call server');
 return result;
}
