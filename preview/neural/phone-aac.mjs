// One transient signed AAC source, decoded by the browser's media element.
// The checksum copy is discarded before creating the URL; no AudioBuffer.
export async function fetchPhoneAAC(response, descriptor, signal){
  if(response.status!==200||!Number.isSafeInteger(descriptor?.bytes)||descriptor.bytes<=0||descriptor.bytes>2*1024*1024||!/^[a-f0-9]{64}$/.test(descriptor.sha256??''))throw Error('Unsigned AAC');
  const blob=await response.blob();
  if(blob.size!==descriptor.bytes)throw Error('AAC size mismatch');
  const raw=await blob.arrayBuffer();
  try{
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),b=>b.toString(16).padStart(2,'0')).join('');
    if(hash!==descriptor.sha256)throw Error('AAC checksum mismatch');
    if(signal?.aborted)throw signal.reason;
  }finally{if(typeof raw.transfer==='function')raw.transfer(0);}
  return blob.type==='audio/mp4'?blob:blob.slice(0,blob.size,'audio/mp4');
}
export function startPhoneAAC(blob,{signal,volume=1,rateScale=1,onEnd,onLevel,makeAudio=()=>new Audio(),urls=URL}={}){
  if(signal?.aborted)throw signal.reason;
  const audio=makeAudio(),url=urls.createObjectURL(blob);
  let live=true,last=0;
  audio.preload='none';audio.volume=volume;audio.playbackRate=rateScale;
  const release=()=>{
    if(!live)return;live=false;last=audio.currentTime;
    signal?.removeEventListener('abort',release);
    audio.removeEventListener('ended',finish);audio.removeEventListener('error',release);
    audio.pause();audio.removeAttribute('src');audio.load();urls.revokeObjectURL(url);
    onLevel?.(null);
  };
  const finish=()=>{release();onEnd?.();};
  signal?.addEventListener('abort',release,{once:true});
  audio.addEventListener('ended',finish,{once:true});audio.addEventListener('error',release,{once:true});
  const ready=(async()=>{
    try{
      audio.src=url;await audio.play();
      if(!live)throw Error('AAC cancelled');
      onLevel?.(v=>{if(live)audio.volume=v;});
      return true;
    }catch(error){release();throw error;}
  })();
  return {ready,cancel:release,clock:()=>live?audio.currentTime:last,get duration(){return audio.duration;}};
}
