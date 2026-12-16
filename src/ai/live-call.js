const SLOT='tykho:private-call-pairing';
const TOKEN=/^[A-Za-z0-9_-]{32,160}$/u;
const QUICK=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.trycloudflare\.com$/u;
const MAX_FRAME=2_500_000;
const MAX_PENDING=12;

export function callPairing(url,token){
  if(typeof url!=='string'||typeof token!=='string'||!TOKEN.test(token))return null;
  try{
    const u=new URL(url);
    if(u.protocol!=='https:'||!QUICK.test(u.hostname)||u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash)return null;
    return {url:u.origin,token,remember:false};
  }catch{return null}
}

export function forgetCallPairing(storage){
  try{(storage??globalThis.sessionStorage)?.removeItem(SLOT)}catch{}
}

export function readCallPairing({loc=globalThis.location,hist=globalThis.history,storage}={}){
  try{storage??=globalThis.sessionStorage}catch{}
  if(loc?.hash){
    const params=new URLSearchParams(loc.hash.slice(1));
    if(params.has('callServer')||params.has('callToken')){
      const config=params.getAll('callServer').length===1&&params.getAll('callToken').length===1
        ?callPairing(params.get('callServer'),params.get('callToken')):null;
      // Drop the credential fragment before any share, referrer, or future navigation.
      try{hist?.replaceState(hist.state,'',loc.pathname+loc.search)}catch{}
      forgetCallPairing(storage);
      if(config)try{storage?.setItem(SLOT,JSON.stringify(config))}catch{}
      return {config,invalid:!config};
    }
  }
  try{
    const saved=JSON.parse(storage?.getItem(SLOT)??'null');
    return {config:callPairing(saved?.url,saved?.token),invalid:false};
  }catch{return {config:null,invalid:false}}
}

export async function checkCallHealth(config,{signal,fetchImpl=fetch}={}){
  const pair=callPairing(config?.url,config?.token);
  if(!pair)return 'invalid';
  const timeout=AbortSignal.timeout(4500);
  const overall=signal?AbortSignal.any([signal,timeout]):timeout;
  try{
    const res=await fetchImpl(pair.url+'/api/call/health',{
      signal:overall,cache:'no-store',credentials:'omit',redirect:'error',
      headers:{Authorization:'Bearer '+pair.token},
    });
    if(res.status===401||res.status===403)return 'invalid';
    if(!res.ok||!(res.headers?.get('content-type')??'').startsWith('application/json'))return 'offline';
    const data=await res.json();
    return data?.ok===true?'online':'offline';
  }catch{return 'offline'}
}

export function watchCallHealth(config,{signal,fetchImpl,onState=()=>{},pause=(ms,signal)=>new Promise(resolve=>{
  if(signal.aborted){resolve();return}
  const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',finish);resolve()};
  const timer=setTimeout(finish,ms);
  signal.addEventListener('abort',finish,{once:true});
})}={}){
  const life=new AbortController();
  const active=signal?AbortSignal.any([signal,life.signal]):life.signal;
  const done=(async()=>{
    for(let i=0;!active.aborted;i++){
      const state=await checkCallHealth(config,{signal:active,fetchImpl});
      if(active.aborted)return;
      onState(state);
      if(state!=='offline')return;
      await pause(Math.min(1000*2**Math.min(i,3),8000),active);
    }
  })();
  return {stop:()=>life.abort(),done};
}

// One independently cancellable WebSocket per turn. The first message pairs and
// sends this transcript exactly once; no transport code ever retries it.
export function socketCallFetch(config,{Socket=globalThis.WebSocket}={}){
  const pair=callPairing(config?.url,config?.token);
  return async (_,{signal,body}={})=>{
    if(!pair||!Socket)throw new Error('Call socket unavailable');
    signal?.throwIfAborted();
    const turn=JSON.parse(body);
    const socket=new Socket('wss://'+new URL(pair.url).hostname+'/api/call/socket');
    const encoder=new TextEncoder();
    let closed=false;
    const cleanup=()=>signal?.removeEventListener('abort',abort);
    const stop=()=>{cleanup();try{if(socket.readyState<2)socket.close()}catch{}};
    let reader;
    const fail=()=>{
      if(closed)return;
      closed=true;reader.error(new Error('Call socket interrupted'));stop();
    };
    const abort=()=>fail();
    const stream=new ReadableStream({
      start(controller){reader=controller},
      cancel(){closed=true;stop()}
    },{highWaterMark:MAX_PENDING});
    socket.onopen=()=>{
      if(closed||signal?.aborted){fail();return}
      try{socket.send(JSON.stringify({token:pair.token,turn}))}catch{fail()}
    };
    socket.onmessage=({data})=>{
      if(closed)return;
      if(typeof data!=='string'||data.length>MAX_FRAME||reader.desiredSize<=0){fail();return}
      try{
        const event=JSON.parse(data);
        reader.enqueue(encoder.encode(data+'\n'));
        if(event.type==='done'||event.type==='error'){closed=true;reader.close();stop()}
      }catch{fail()}
    };
    socket.onerror=fail;
    socket.onclose=fail;
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted)fail();
    return new Response(stream,{headers:{'content-type':'application/x-ndjson'}});
  };
}
