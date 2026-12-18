// Decode during listening, never on the visible canvas. The same video element
// is rewound and reused so the codec, cached bytes and first GOP are warm.
export function makeReactionPrimer(video) {
 let pending, controller, prepared = false;
 const hasFirstFrame=()=>video.readyState>=2&&video.currentTime<.01&&!video.seeking&&video.paused;
 const rewind = signal => {
  if (video.currentTime < .005 && !video.seeking) return Promise.resolve();
  return waitFor((ok, fail) => {
   const onSeek = () => ok();
   const onError = () => fail();
   video.addEventListener("seeked", onSeek);
   video.addEventListener("error", onError);
   video.currentTime = 0;
   return () => { video.removeEventListener("seeked", onSeek); video.removeEventListener("error", onError); };
  }, signal);
 };
 function waitFor(subscribe, signal) {
  return new Promise((resolve, reject) => {
   let dispose = () => {};
   const done = callback => value => {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    dispose();
    callback(value);
   };
   const ok = done(resolve), fail = done(reject);
   const stop = () => fail(new Error("reaction primer cancelled"));
   const timer = setTimeout(() => fail(new Error("reaction primer timeout")), 1200);
   signal.addEventListener("abort", stop, {once:true});
   if (signal.aborted) { stop(); return; }
   try { dispose = subscribe(ok, fail); } catch (e) { fail(e); }
  });
 }
 function start() {
  if (pending || prepared || typeof video.requestVideoFrameCallback !== "function") return pending;
  controller = new AbortController();
  const {signal} = controller;
  pending = (async () => {
   try {
    await rewind(signal);
    if(!signal.aborted&&hasFirstFrame())return prepared=true;
    await waitFor((ok,fail) => {
     const cb = video.requestVideoFrameCallback(ok);
     void video.play().catch(fail);
     return () => video.cancelVideoFrameCallback(cb);
    }, signal);
    video.pause();
    await rewind(signal);
    return prepared = !signal.aborted && video.readyState >= 2 && video.currentTime < .01;
   } catch {
    // Prewarming is opportunistic; the normal decoded-frame path still works.
    return false;
   } finally {
    if (!signal.aborted&&!video.paused) video.pause();
    pending = null;
   }
  })();
  return pending;
 }
 return {
  start,
  get prepared() { return prepared; },
  take() {
   const warm = prepared;
   if(pending) { controller.abort(); if(!video.paused)video.pause(); }
   prepared = false;
   return warm;
  },
  stop() { if (pending) controller.abort(); prepared = false; }
 };
}
