import {capableIPhoneScreen,videoDeviceScreen} from './mobile-media-release.mjs';
// Unknown handset/zoomed/iPhone SE uses smallest same-identity V8 rendition.
// Desktop and other supported non-iPhone clients retain the full-size pack.
export function v8DeviceTier(config,host=globalThis.window){
 if(!config?.low||!host)return config;
 const nav=host.navigator,dpr=host.devicePixelRatio,screen=videoDeviceScreen(host);
 const iphone=/\biPhone\b/.test(nav?.userAgent??'');
 if((iphone&&!capableIPhoneScreen(nav,screen,dpr))||!Number.isFinite(dpr))return {...config,...config.low,low:undefined};
 return config;
}
