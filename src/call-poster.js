import {getEnabledCompanionSex} from '../shared/companions.mjs';
import {rocketboxTopAt,rocketboxWardrobePoster,rocketboxWardrobePosters} from './rocketbox-wardrobe.js';
import {callBackdrop,callRooms,savedCallRoom} from './call-backdrop.js';
import {callHairstyle,callHairstyles,savedHair} from './call-hair-catalog.js';
import {callTops,savedTop,validTop} from './call-top-options.js';

const castFor=gender=>gender==='male'?'marko':'mira';
const genderFor=avatar=>getEnabledCompanionSex(avatar?.gender);
let embedded,versions;

// Current default room/day portraits are embedded as the offline fallback.
export function portraitSource(avatar){
  const gender=genderFor(avatar);
  if(!embedded){
    try{embedded=JSON.parse(document.getElementById('boot-posters').textContent)}catch{}
  }
  if(avatar?.rocketbox)
    return embedded?.rocketbox?.[gender]??new URL(rocketboxPosterPath(gender,12,'default'),document.baseURI).href;
  return embedded?.[gender]??new URL('avatars/'+castFor(gender)+'-poster.webp',document.baseURI).href;
}

export function callPosterPath(gender,top,hair,hour=19,room){
  const backdrop=callBackdrop(gender,hour,room);
  const outfit=validTop(gender,top);
  const style=callHairstyle(gender,hair)?.id??'default';
  return 'posters/current/'+backdrop.id+'-'+outfit+'-'+style+'.webp';
}

export function rocketboxPosterPath(gender,hour,room){
 return 'posters/rocketbox/'+callBackdrop(gender,hour,room).id+'.webp';
}
export const rocketboxPosterFiles=[...Object.entries(callRooms).flatMap(([gender,rooms])=>
 rooms.flatMap(({id})=>[12,19].map(hour=>rocketboxPosterPath(gender,hour,id)))),...rocketboxWardrobePosters];
export const callPosterFiles=Object.keys(callTops).flatMap(gender=>
  callRooms[gender].flatMap(({id})=>[12,19].flatMap(hour=>
    Object.keys(callTops[gender]).flatMap(outfit=>
      [null,...callHairstyles[gender].map(hair=>hair.id)].map(hair=>callPosterPath(gender,outfit,hair,hour,id))))));

export function wardrobePortrait(avatar,top,hair,hour=new Date().getHours(),room){
  const gender=genderFor(avatar);
  const path=avatar?.rocketbox?(rocketboxWardrobePoster(gender,top)??rocketboxPosterPath(gender,hour,room)):callPosterPath(gender,top,hair,hour,room);
  if(!versions){
    try{versions=JSON.parse(document.getElementById('boot-plan').textContent).callPosters}catch{}
  }
  return new URL(versions?.[path]??path,document.baseURI).href;
}

export function savedWardrobePortrait(avatar){
  if(!avatar)return portraitSource(avatar);
  const gender=genderFor(avatar);
  const hour=new Date().getHours();
  return wardrobePortrait(avatar,avatar.rocketbox?rocketboxTopAt(gender,hour):savedTop(gender),savedHair(gender),hour,savedCallRoom(gender));
}

export function fallbackPortrait(img,avatar){
  const fallback=portraitSource(avatar);
  if(img.src!==fallback)img.src=fallback;
}

// An embedded still remains visible even if the exact outfit image is
// waiting on a cold network request.
export function posterBackdrop(src,avatar,hour=new Date().getHours(),room=savedCallRoom(genderFor(avatar))){
  if(avatar?.rocketbox&&src.includes('/posters/rocketbox-wardrobe/')){
    const bg=callBackdrop(genderFor(avatar),hour,room).large;
    let version;try{version=JSON.parse(document.getElementById('boot-plan').textContent).callBackdrops?.[bg]}catch{}
    return {'data-poster-kind':'rb-wardrobe',style:{backgroundImage:'url("'+new URL(version??bg,document.baseURI).href+'")'}};
  }
  const base=portraitSource(avatar);
  return src===base?{}:{'data-poster-kind':'wardrobe',style:{backgroundImage:'url("'+base+'")'}};
}
