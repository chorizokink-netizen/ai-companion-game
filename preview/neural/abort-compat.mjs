// Some supported Safari/WebKit versions implement AbortSignal.timeout but not
// AbortSignal.any. Use a scoped composition instead of modifying the host API.
// The fallback detaches all listeners on the first abort, including pre-aborted
// parents, and preserves their reason just like the native method.
export function anyPreviewSignal(signals){
  if(typeof AbortSignal.any==='function')return AbortSignal.any(signals);
  const controller=new AbortController();
  const sources=[...signals];
  const off=()=>{for(const signal of sources)signal.removeEventListener('abort',cancel);};
  function cancel(event){
    off();controller.abort(event.target.reason);
  }
  for(const signal of sources){
    if(signal.aborted){controller.abort(signal.reason);return controller.signal;}
  }
  for(const signal of sources)signal.addEventListener('abort',cancel,{once:true});
  return controller.signal;
}
