// Do not guess from user-agent or effectiveType (unavailable on iOS Safari).
// A sizeable, recently completed same-origin transfer gives a conservative
// fast-link signal. Cached responses and tiny timing samples are not evidence.
export function fastPiperWarmup(samples,origin,now){
  return samples.some(entry=>{
    if(!['script','link','fetch','img','other'].includes(entry.initiatorType)||
       entry.transferSize<64*1024||entry.duration<=0||now-entry.responseEnd>3500||
       entry.transferSize/entry.duration<1600)return false; // about 13 Mbit/s incl. RTT
    try{
      const url=new URL(entry.name);
      return url.origin===origin&&/\/(?:assets|avatars|models|posters)\//u.test(url.pathname);
    }catch{return false}
  });
}
