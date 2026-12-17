import {warmStartupAsset} from './startup-assets.js';

import {callOptions,rocketboxPath} from './call-experience.js';

const hinted=new Set();
function preload(url,rel,as){
  const href=new URL(url,document.baseURI).href;
  if(hinted.has(href))return;
  hinted.add(href);
  const link=document.createElement('link');
  link.rel=rel;
  if(as)link.as=as;
  if(rel==='modulepreload'||as==='style')link.crossOrigin='anonymous';
  link.href=href;
  document.head.append(link);
}
export function preloadSelection(saved){
  try{
    const plan=JSON.parse(document.getElementById('boot-plan').textContent);
    // Fetch only the requested cast; the alternate is cached after first scene.
    if(saved)warmStartupAsset(callOptions(location.search).rocketbox?rocketboxPath(saved.gender):plan.callModels[saved.gender==='male'?'male':'female']);
    for(const url of plan.modules)preload(url,'modulepreload');
    for(const url of plan.styles)preload(url,'preload','style');
    preload('models/call-background.webp','preload','image');
  }catch{}
}
