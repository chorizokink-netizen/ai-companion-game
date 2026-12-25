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

// WebKit can expose the nested viewport as screen.height in the Video
// iframe. The same-origin game shell reports the full device screen.
export function videoDeviceScreen(host=globalThis.window){
  const local=host?.screen;
  if(!host)return local;
  try{
    const parent=host.parent;
    if(parent&&parent!==host&&parent.location.origin===host.location.origin){
      const display=parent.screen;
      if(Number.isFinite(display?.width)&&Number.isFinite(display?.height)&&display.width>0&&display.height>0)
        return display;
    }
  }catch{}
  return local;
}

export function videoMediaReleases({native540=false,compact,hd,sd,se,phone360=false,nav,screen,dpr,gradeOnly=false}){
  const high=pathFor(hd,720)?{release:hd,variant:'mobile-720',grade:true}:null;
  const low=pathFor(sd,540)?{release:sd,variant:'mobile-540',grade:sd.graded===true}:null;
  const eligible=(...tiers)=>tiers.filter(tier=>tier&&(!gradeOnly||tier.grade));
  // Validated replacements never request a 720p or master decoder.
  if(native540){
    const width=phone360?360:432;
    const small=pathFor(se,width)?{release:se,variant:'mobile-'+width,grade:se.graded===true}:null;
    // Conservative native decode: SE/unknown handset must never silently
    // fall back to a bigger decoder. Desktop/modern iPhone may use 540.
    return capableIPhoneScreen(nav,screen,dpr)?(low?[low]:[]):(small?[small]:[]);
  }
  if (!compact) return gradeOnly?eligible(high,low):eligible(high);
  if (capableIPhoneScreen(nav,screen,dpr)) return eligible(high,low);
  return eligible(low);
}
