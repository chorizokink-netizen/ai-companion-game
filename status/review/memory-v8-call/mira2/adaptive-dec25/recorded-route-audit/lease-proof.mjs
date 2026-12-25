// Candidate acceptance contract only; this verifier does not capture output.
// A native `ended` event must be observed before teardown; the player's timeout
// fallback is not equivalent to completion. Record each source assignment anew.
export function verifyRecordedLease(row,{expectedId,fps=30,expectedFrames,muted=false}={}){
  const errors=[];
  if(!row||row.clipId!==expectedId||row.exact!==true)errors.push('wrong or nonexact clip');
  if(!Number.isInteger(row?.leaseId)||row.leaseId<1)errors.push('missing unique media lease');
  if(!Number.isFinite(row?.startedAtMs)||!Number.isFinite(row?.endedAtMs)||row.endedAtMs<=row.startedAtMs||row.nativeEnded!==true)errors.push('no native completion');
  if(!Number.isFinite(row?.releasedAtMs)||row.releasedAtMs<row.endedAtMs||row.retired!==true)errors.push('missing release after end');
  if(!Number.isInteger(expectedFrames)||expectedFrames<=0||!Number.isInteger(row?.frames)||row.frames<expectedFrames-1||!Number.isFinite(row?.lastMediaTime)||row.lastMediaTime<(expectedFrames-2)/fps)errors.push('incomplete presented frames');
  if(row?.muted!==muted||(!muted&&!(row?.volume>0)))errors.push('incorrect audio controls');
  // This is a result from independent capture, NOT source file RMS, track count,
  // media callback, or synthetic speech shim. Capture generation happens outside
  // this verifier; the digest and matching source lease are recorded in CI evidence.
  const c=row?.outputCapture;
  if(!c||c.kind!=='independent-output-pcm'||c.leaseId!==row?.leaseId||typeof c.sha256!=='string'||!/^[a-f0-9]{64}$/.test(c.sha256)||!Number.isFinite(c.rms)||c.rms<0||!Number.isFinite(c.startMs)||!Number.isFinite(c.endMs)||c.startMs>row.startedAtMs||c.endMs<row.endedAtMs||!(muted?c.rms<=0.001:c.rms>0.001))errors.push('independent audible/mute output proof missing');
  return {pass:errors.length===0,errors};
}
export function verifyCallTurns(turns,expectedCount){
  const errors=[];const seen=new Set(),recorded=[];
  if(!Array.isArray(turns)||turns.length!==expectedCount)return {pass:false,errors:['wrong completed turn count']};
  for(const [i,t] of turns.entries()){
    if(t.turn!==i+1||!['recorded','real-fallback'].includes(t.outputKind)||t.completed!==true||t.outputVerified!==true)errors.push(`turn ${i+1}: unknown, incomplete or silent output`);
    if(t.outputKind==='recorded'){
      if(!t.leaseId||seen.has(t.leaseId)||t.leaseProofPassed!==true)errors.push(`turn ${i+1}: reused/unproved lease`);
      seen.add(t.leaseId);recorded.push(t.turn);
    }
  }
  if(!recorded.some(n=>n>Math.floor(expectedCount*.75)))errors.push('no recorded speech exercised late in run');
  return {pass:errors.length===0,errors,recordedTurns:recorded.length,fallbackTurns:turns.filter(t=>t.outputKind==='real-fallback').length};
}
