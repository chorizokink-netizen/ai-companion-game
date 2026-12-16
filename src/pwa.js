import {usesAppearanceCarrier} from './avatarCustomization.js'
// An active game is never reloaded. A staged update becomes active when
// the last client using the previous release has been closed.
export function saveOfflineAvatar(avatar){
  const selection=avatar?{gender:avatar.gender,hair:avatar.hair,outfit:avatar.outfit,customFace:usesAppearanceCarrier(avatar),mature:avatar.gender==='male'&&(avatar.face?.age??0)>0}:null;
  navigator.serviceWorker?.controller?.postMessage({type:'TYKHO_AVATAR',avatar:selection});
}
export function saveOfflineRoomDesign(roomDesign){
  navigator.serviceWorker?.controller?.postMessage({type:'TYKHO_ROOM_DESIGN',roomDesign});
}
export function saveOfflinePet(coat){
  navigator.serviceWorker?.controller?.postMessage({type:'TYKHO_PET',coat})
}
const lastReleaseKey = 'tykho:pwa-release';
export function registerPwa(onUpdated) {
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
    try{
      saveOfflineAvatar(JSON.parse(localStorage.getItem('tykho:avatar')));
      saveOfflineRoomDesign(JSON.parse(localStorage.getItem('tykho:roomDesign')));
      saveOfflinePet(JSON.parse(localStorage.getItem('tykho:pet')));
    }catch{}
  };
  sw.addEventListener('controllerchange',controllerChanged);
  controllerChanged();
  const register=()=>sw.register('./sw.js', {updateViaCache:'none'})
    .then(registration=>registration.update()).catch(()=>{});
  let firstFrame, delay;
  if(sw.controller)void register();
  else {
    // Don't download the full offline room while the first avatar is loading.
    const start=()=>{
      firstFrame?.disconnect();
      clearTimeout(delay);
      if(alive)void register();
    };
    firstFrame=new MutationObserver(()=>{
      if(document.querySelector('.companion-canvas[data-scene-ready="true"]'))start();
    });
    firstFrame.observe(document,{subtree:true,attributes:true,attributeFilter:['data-scene-ready']});
    delay=setTimeout(start,5000); // Also prepare offline from the age screen.
    if(document.querySelector('.companion-canvas[data-scene-ready="true"]'))start();
  }
  return () => {
    alive = false;
    clearTimeout(delay);
    firstFrame?.disconnect();
    sw.removeEventListener('controllerchange',controllerChanged);
  };
}
