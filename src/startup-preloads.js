import {warmStartupAsset} from './startup-assets.js';

export function preloadSelection(saved){
  try{
    const plan=JSON.parse(document.getElementById('boot-plan').textContent);
    const c=plan.avatars[saved?.gender==='male'?'man':'woman'];
    const hair={wave:'sweep',bun:'tied',long:'bob'}[saved?.hair]??saved?.hair;
    const selected=saved?.outfit;
    const outfit=Object.hasOwn(c.outfits,selected)?selected:({knit:'sweater',shirt:'formal',hoodie:'sport',overalls:'home'}[selected]??selected);
    const greet=path=>{
      if(!path.endsWith('.js'))return warmStartupAsset(path);
      const link=document.createElement('link');
      link.rel='modulepreload';
      link.crossOrigin='anonymous';link.href=path;document.head.append(link);
    };
    if(plan.callModels){
      for(const url of plan.modules)greet(url);
      if(saved)greet(plan.callModels[saved.gender==='male'?'male':'female']);
      return;
    }
    for(const url of [...plan.modules,plan.manifestUrl,c.base,
      Object.hasOwn(c.outfits,outfit)?c.outfits[outfit]:c.outfits[c.default.outfit],
      Object.hasOwn(c.hair,hair)?c.hair[hair]:null].filter(Boolean))greet(url);
  }catch{}
}
