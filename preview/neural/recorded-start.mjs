export const recordedStartBudgetMs=850;

// Limit only startup, not the duration of a successfully playing reply.
// The same abort signal owns the fetches and the player's pending frame.
export function recordedStart(sessionSignal, budgetMs=recordedStartBudgetMs){
  const startup=new AbortController();
  const signal=startup.signal;
  const fromSession=()=>startup.abort(sessionSignal.reason);
  if(sessionSignal.aborted)fromSession();
  else sessionSignal.addEventListener('abort',fromSession,{once:true});
  const timer=setTimeout(()=>startup.abort(),budgetMs);
  const started=()=>clearTimeout(timer);
  function wait(promise){
    return new Promise((resolve,reject)=>{
      const stop=()=>reject(signal.reason);
      if(signal.aborted)stop();
      else signal.addEventListener('abort',stop,{once:true});
      Promise.resolve(promise).then(
        value=>{signal.removeEventListener('abort',stop);resolve(value);},
        error=>{signal.removeEventListener('abort',stop);reject(error);},
      );
    });
  }
  const dispose=()=>{started();sessionSignal.removeEventListener('abort',fromSession);};
  return {signal,started,wait,dispose,stop(){dispose();startup.abort();}};
}
