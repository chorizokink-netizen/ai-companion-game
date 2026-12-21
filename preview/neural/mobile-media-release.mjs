const pathFor=(release,width)=>new RegExp('^media-mobile-'+width+'-[a-f0-9]{16}/$').test(release?.path??'');

// Safari does not expose a model identifier. The short/long device screen
// sides and native DPR distinguish the SE displays from the 13 mini and
// larger modern iPhone displays, even with landscape or a resized iframe.
// Unknown/zoomed devices keep the established compact profile.
export function capableIPhoneScreen(nav=globalThis.navigator,screen=globalThis.screen,dpr=globalThis.devicePixelRatio){
  if (!/\biPhone\b/.test(nav?.userAgent??'') || !Number.isFinite(dpr) || dpr<2.75) return false;
  const pixels=[screen?.width,screen?.height];
  if (!pixels.every(Number.isFinite)) return false;
  return Math.min(...pixels)>=375&&Math.max(...pixels)>=812;
}

export function videoMediaReleases({compact,hd,sd,nav,screen,dpr}){
  const high=pathFor(hd,720)?{release:hd,variant:'mobile-720',grade:true}:null;
  const low=pathFor(sd,540)?{release:sd,variant:'mobile-540',grade:sd.graded===true}:null;
  if (!compact) return high?[high]:[];
  if (capableIPhoneScreen(nav,screen,dpr)) return [high,low].filter(Boolean);
  return low?[low]:[];
}
