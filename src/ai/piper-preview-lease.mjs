// A Video call owns just one Piper Worker at a time; the planar UI and 3D
// Worker do not share its lifecycle. Only recycle after playback releases PCM.
export const previewPiperPolicy={every:12,heapGrowthBytes:40_000_000};
const cancelled=()=>new DOMException('Speech cancelled','AbortError');
export function createPreviewPiperLease({makeWorker,signal,isOnline=()=>true,onEvent=()=>{},policy=previewPiperPolicy}){
  let owner,seq=0,nextJob=0,closed=false;
  const emit=(type,detail)=>{try{onEvent({type,...detail})}catch{}};
  const alive=()=>!closed&&!signal?.aborted;
  function retire(w,reason){
    if(owner!==w)return;
    owner=null;
    try{w.worker.terminate()}catch{}
    for(const job of w.jobs.values())job.finish(cancelled());
    emit('retired',{generation:w.id,reason,utterances:w.utterances,heapBytes:w.lastHeap,baselineHeapBytes:w.baseline});
  }
  function ensure(){
    if(!alive())throw cancelled();
    if(owner)return owner;
    const w={id:++seq,worker:makeWorker(),jobs:new Map(),utterances:0,baseline:null,lastHeap:null,prepared:false};
    owner=w;
    w.worker.addEventListener('message',({data})=>{
      if(owner!==w)return;
      const job=w.jobs.get(data?.id);
      if(!job)return;
      if(data.wave instanceof ArrayBuffer&&data.wave.byteLength>=44&&typeof data.part==='string'){
        job.chunk({wave:data.wave,text:data.part,source:'piper',index:data.index,style:data.style,gap:data.gap});
      }else if(data.ok===true){
        const bytes=Number.isSafeInteger(data.heapBytes)&&data.heapBytes>0?data.heapBytes:null;
        if(bytes!==null){w.baseline??=bytes;w.lastHeap=bytes;}
        job.finish(null,{generation:w.id,heapBytes:bytes,token:job.id});
      }else if(data.ok===false)job.finish(new Error('Local Ukrainian speech unavailable'));
    });
    w.worker.addEventListener('error',()=>{
      if(owner!==w)return;
      for(const job of w.jobs.values())job.finish(new Error('Local speech worker failed'));
      retire(w,'worker-error');
    });
    emit('launched',{generation:w.id});
    return w;
  }
  function prepare(baseUrl){
    if(!alive())return;
    const w=ensure();if(w.prepared)return;
    w.prepared=true;
    try{w.worker.postMessage({type:'prepare',baseUrl,previewTrackHeap:true});}
    catch(error){w.prepared=false;throw error;}
  }
  function synthesize({text,gender,baseUrl,voiceStyle,signal:turnSignal,chunk,timeout=24_000}){
    return new Promise((resolve,reject)=>{
      if(!alive()||turnSignal?.aborted)return reject(cancelled());
      const w=ensure(),id=++nextJob;
      function finish(error,receipt){
        if(!w.jobs.delete(id))return;
        clearTimeout(timer);turnSignal?.removeEventListener('abort',abort);
        if(error)reject(error);else resolve(receipt);
      }
      function cancel(){try{w.worker.postMessage({id,type:'cancel'})}catch{}}
      function abort(){cancel();finish(cancelled());}
      const timer=setTimeout(()=>{cancel();finish(new Error('Local speech timed out'));},timeout);
      w.jobs.set(id,{id,finish,chunk});turnSignal?.addEventListener('abort',abort,{once:true});
      try{w.worker.postMessage({id,type:'synthesize',text,gender,baseUrl,voiceStyle,previewTrackHeap:true});}
      catch(error){finish(error);}
    });
  }
  function afterPlayback(receipt){
    const w=owner;
    if(!alive()||!w||!receipt||w.id!==receipt.generation||!Number.isSafeInteger(receipt.token)||receipt.token<=(w.lastPlaybackToken??0))return;
    w.lastPlaybackToken=receipt.token;
    w.utterances++;
    const growth=w.baseline===null||w.lastHeap===null?null:Math.max(0,w.lastHeap-w.baseline);
    emit('played',{generation:w.id,utterances:w.utterances,heapBytes:w.lastHeap,growthBytes:growth});
    const reason=growth!==null&&growth>policy.heapGrowthBytes?'heap':w.utterances>=policy.every?'interval':null;
    if(!reason||w.jobs.size)return;
    // WebKit can fail to bootstrap a fresh module Worker when actually offline.
    // Keep an already functional offline synthesizer until connectivity resumes.
    if(!isOnline()){emit('retirement-deferred',{generation:w.id,reason:'offline',trigger:reason});return;}
    retire(w,reason);
    // Recreate just the Worker bootstrap; the new graph initializes on demand.
    // Never hold the outgoing and incoming ONNX sessions at the same time.
    try{ensure();}catch{}
  }
  function dispose(){
    if(closed)return;
    closed=true;signal?.removeEventListener('abort',dispose);
    if(owner)retire(owner,'call-ended');
  }
  signal?.addEventListener('abort',dispose,{once:true});
  return {prepare,synthesize,afterPlayback,dispose};
}
