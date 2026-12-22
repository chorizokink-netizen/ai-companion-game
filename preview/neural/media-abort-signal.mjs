/** A fetch deadline that also honors an optional call/session abort. */
export function mediaAbortSignal(parent, timeoutMs) {
  // Android 14 SDK's built-in Chrome 113 has timeout(), but not any().
  if (typeof AbortSignal.timeout==='function' &&
      (!parent || typeof AbortSignal.any==='function')) {
    const deadline=AbortSignal.timeout(timeoutMs);
    return parent?AbortSignal.any([parent,deadline]):deadline;
  }
  const controller=new AbortController();
  if (parent?.aborted) {
    controller.abort(parent.reason);
    return controller.signal;
  }
  const fromParent=()=>{
    clearTimeout(timer);
    controller.abort(parent.reason);
  };
  const timer=setTimeout(()=>{
    parent?.removeEventListener('abort',fromParent);
    controller.abort(new DOMException('Media request timed out','TimeoutError'));
  },timeoutMs);
  parent?.addEventListener('abort',fromParent,{once:true});
  return controller.signal;
}
