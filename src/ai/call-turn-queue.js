// Browser speech recognition can finalise clauses separately. Hold their text
// until there is a quiet interval, and keep it through a transient reconnect.
export const CALL_TURN_QUIET_MS=650;
export const CALL_TURN_FINAL_WAIT_MS=2500;
export const CALL_TURN_PREVIEW_MS=440;
const CONTINUATION_QUIET_MS=1150;
// An explicit connector or trailing comma strongly suggests another clause.
const looksIncomplete=text=>/[,;:…]$/u.test(text)||/(?:^|\s)(?:і|й|та|але|або|бо|щоб|що|тому що|коли|якщо|для|and|or|but|because|if|so that|albo|ale|bo|że|żeby|jeśli)[.!?]*$/iu.test(text);

export function createCallTurnQueue(clock,commit,preview){
  let timer=null,previewTimer=null,cutoff=null,parts=[],active=false,endedAt,recognizedAt,previewed=false;
  const clearWait=()=>{
    if(timer!==null)clock.clearTimeout(timer);
    if(previewTimer!==null)clock.clearTimeout(previewTimer);
    timer=previewTimer=null;
  };
  const clearCutoff=()=>{if(cutoff!==null)clock.clearTimeout(cutoff);cutoff=null};
  function clear(){
    clearWait();clearCutoff();parts=[];active=previewed=false;endedAt=recognizedAt=undefined;
  }
  function arm(){
    clearWait();
    if(active||!parts.length)return;
    const pause=looksIncomplete(parts.at(-1))?CONTINUATION_QUIET_MS:CALL_TURN_QUIET_MS;
    const due=(endedAt??recognizedAt)+pause;
    // A speculative backchannel is not a committed reply. Require actual VAD
    // end and explicit punctuation on a complete clause, never on a fragment.
    const words=parts.join(' ').slice(0,800);
    if(preview&&!previewed&&endedAt!==undefined&&pause===CALL_TURN_QUIET_MS&&
       /(?<![.!?])[.!?][»”"]?$/u.test(words)&&words.trim().split(/\s+/u).length>=3){
      previewTimer=clock.setTimeout(()=>{
        previewTimer=null;
        if(previewed||active||clock.now()-endedAt>480)return;
        previewed=true;
        preview(words,{speechEndedAt:endedAt,recognizedAt,source:'web-speech'});
      },Math.max(0,endedAt+CALL_TURN_PREVIEW_MS-clock.now()));
    }
    const flush=()=>{
      const text=parts.join(' ').slice(0,800);
      const timing={speechEndedAt:endedAt,recognizedAt,source:'web-speech'};
      clear();
      if(text)commit(text,timing);
    };
    timer=clock.setTimeout(flush,Math.max(0,due-clock.now()));
  }
  return {
    began(){active=true;endedAt=undefined;clearWait();clearCutoff()},
    ended(at=clock.now()){
      active=false;endedAt=at;clearCutoff();arm();
      // A late final must not inherit the timestamp of an unrelated utterance.
      if(!parts.length)cutoff=clock.setTimeout(()=>{
        cutoff=null;
        if(!active&&!parts.length)endedAt=undefined;
      },CALL_TURN_FINAL_WAIT_MS);
    },
    finals(text,{withoutEnd=false}={}){
      if(!text)return;
      recognizedAt=clock.now();
      parts.push(text);
      if(withoutEnd&&active){active=false;endedAt=undefined}
      clearCutoff();arm();
    },
    pending:()=>Boolean(active||parts.length||cutoff!==null),
    clear,
  };
}
