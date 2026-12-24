// Keep current visible clip in the one native player until the matching AAC buffer is ready.
// A failed or aborted audio prepare must never detach the listening source.
export async function prepareNativeRecordedPair({audio,clip,signal}){
 if(signal?.aborted)throw signal.reason;
 const readyAudio=await audio();
 if(signal?.aborted)throw signal.reason;
 const readyClip=await clip();
 if(signal?.aborted){readyClip.release?.();throw signal.reason;}
 return [readyClip,readyAudio];
}
