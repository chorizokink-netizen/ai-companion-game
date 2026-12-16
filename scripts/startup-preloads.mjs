// Kick off only the editor's initial selection in parallel with JS. For returning
// avatars, the renderer loads their real saved selection instead of the default.
export function startupPreloads(modelUrls){
  return `<script>(()=>{try{
    if(localStorage.getItem('tykho:age')!=='true'||localStorage.getItem('tykho:ageDenied')==='true'||JSON.parse(localStorage.getItem('tykho:avatar')))return;
    for(const url of ${JSON.stringify(modelUrls)}){
      const link=document.createElement('link');link.rel='preload';link.as='fetch';link.crossOrigin='anonymous';link.href=url;document.head.append(link);
    }
  }catch{}})();</script>`;
}
