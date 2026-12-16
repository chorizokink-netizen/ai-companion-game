export function preloadSelection(saved){
  try{
    const plan=JSON.parse(document.getElementById('boot-plan').textContent);
    const c=plan.avatars[saved?.gender==='male'?'man':'woman'];
    const hair={wave:'sweep',bun:'tied',long:'bob'}[saved?.hair]??saved?.hair;
    const outfit={knit:'sweater',shirt:'formal',hoodie:'sport',overalls:'home'}[saved?.outfit]??saved?.outfit;
    const greet=path=>{
      const link=document.createElement('link');
      link.rel=path.endsWith('.js')?'modulepreload':'preload';
      if(link.rel==='preload')link.as='fetch';
      link.crossOrigin='anonymous';link.href=path;document.head.append(link);
    };
    for(const url of [...plan.modules,'models/manifest.json?v=8',c.base,
      Object.hasOwn(c.outfits,outfit)?c.outfits[outfit]:c.outfits[c.default.outfit],
      Object.hasOwn(c.hair,hair)?c.hair[hair]:null].filter(Boolean))greet(url);
  }catch{}
}
