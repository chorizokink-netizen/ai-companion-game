// An active game is never reloaded. A staged update becomes active when
// the last client using the previous release has been closed.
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
  sw.addEventListener('controllerchange', detect);
  detect();
  sw.register('./sw.js', {updateViaCache:'none'}).then(registration => registration.update()).catch(() => {});
  return () => {
    alive = false;
    sw.removeEventListener('controllerchange', detect);
  };
}
