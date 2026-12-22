import {activeAvatarSelection} from './companion-selection.js';
import {callOptions} from './call-experience.js';

// An active game is never reloaded. A staged update becomes active when
// the last client using the previous release has been closed.
export function saveOfflineAvatar(avatar,{warm=false,rocketbox=callOptions(location.search).rocketbox}={}){
  const active=activeAvatarSelection(avatar);
  const selection=active?{gender:active.gender,hair:active.hair,outfit:active.outfit,rocketbox}:null;
  navigator.serviceWorker?.controller?.postMessage({type:'TYKHO_AVATAR',avatar:selection,warm});
}
const lastReleaseKey = 'tykho:pwa-release';
export function registerPwa(onUpdated,{observeOnly=false}={}) {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || window.Capacitor?.isNativePlatform?.()) return () => {};
  const sw = navigator.serviceWorker;
  let alive = true;
  function detect() {
    try {
      const controller = sw.controller;
      if (!alive || !controller) return;
      const channel = new MessageChannel();
      channel.port1.onmessage = ({data}) => {
        const {id,migrated} = data || {};
        channel.port1.close();
        if (!alive || typeof id !== 'string' || !/^[a-f0-9]{20}$/.test(id)) return;
        try {
          const previous = localStorage.getItem(lastReleaseKey);
          localStorage.setItem(lastReleaseKey, id);
          if (previous !== id && (previous || migrated)) onUpdated?.();
        } catch { /* Storage can be disabled. */ }
      };
      controller.postMessage('TYKHO_RELEASE', [channel.port2]);
      setTimeout(() => channel.port1.close(), 1500);
    } catch { /* Some browsers disallow service-worker access. */ }
  }
  const controllerChanged=()=>{
    detect();
    try{saveOfflineAvatar(JSON.parse(localStorage.getItem('tykho:avatar')),{warm:true})}catch{}
  };
  sw.addEventListener('controllerchange',controllerChanged);
  detect();
  const register=()=>sw.register('./sw.js', {updateViaCache:'none'})
    .then(registration=>registration.update()).catch(()=>{});
  let firstFrame, fallback;
  if(!observeOnly) {
    // On both fresh and returning calls, keep the update check and release
    // pre-cache off the first-frame path. Keep a fallback for WebGL failures.
    const start=()=>{
      firstFrame?.disconnect();
      clearTimeout(fallback);
      if(alive)void register();
    };
    const ready=()=>document.querySelector('.companion-canvas[data-avatar-ready="true"]');
    firstFrame=new MutationObserver(()=>{if(ready())start()});
    firstFrame.observe(document,{subtree:true,attributes:true,attributeFilter:['data-avatar-ready']});
    // Avoid competing with the multi-megabyte Rocketbox download.
    fallback=setTimeout(start,callOptions(location.search).rocketbox?26000:8000);
    if(ready())start();
  }
  return () => {
    alive = false;
    firstFrame?.disconnect();
    clearTimeout(fallback);
    sw.removeEventListener('controllerchange',controllerChanged);
  };
}
