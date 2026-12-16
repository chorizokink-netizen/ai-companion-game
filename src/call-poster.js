import {callBackdrop} from './call-backdrop.js';
import {callHairstyle,callHairstyles,savedHair} from './call-hair-catalog.js';
import {callTops,savedTop,validTop} from './call-top-options.js';

const castFor=gender=>gender==='male'?'marko':'mira';
const genderFor=avatar=>avatar?.gender==='male'?'male':'female';
let embedded,versions;

// Keep the existing inline cast portrait for daylight and offline fallback.
// The wardrobe assets are authored against the default evening rooms only.
export function portraitSource(avatar){
  const gender=genderFor(avatar);
  if(!embedded){
    try{embedded=JSON.parse(document.getElementById('boot-posters').textContent)}catch{}
  }
  return embedded?.[gender]??new URL('avatars/'+castFor(gender)+'-poster.webp',document.baseURI).href;
}

export function callPosterPath(gender,top,hair,hour=19){
  if(callBackdrop(gender,hour).variant!=='evening')return null;
  const outfit=validTop(gender,top);
  const style=callHairstyle(gender,hair)?.id??'default';
  return 'posters/'+castFor(gender)+'-'+outfit+'-'+style+'.webp';
}

export const callPosterFiles=Object.keys(callTops).flatMap(gender=>
  Object.keys(callTops[gender]).flatMap(outfit=>
    [null,...callHairstyles[gender].map(hair=>hair.id)].map(hair=>callPosterPath(gender,outfit,hair))));

export function wardrobePortrait(avatar,top,hair,hour=new Date().getHours()){
  const gender=genderFor(avatar);
  const path=callPosterPath(gender,top,hair,hour);
  if(!path)return portraitSource(avatar);
  if(!versions){
    try{versions=JSON.parse(document.getElementById('boot-plan').textContent).callPosters}catch{}
  }
  return new URL(versions?.[path]??path,document.baseURI).href;
}

export function savedWardrobePortrait(avatar){
  if(!avatar)return portraitSource(avatar);
  const gender=genderFor(avatar);
  return wardrobePortrait(avatar,savedTop(gender),savedHair(gender));
}

export function fallbackPortrait(img,avatar){
  const fallback=portraitSource(avatar);
  if(img.src!==fallback)img.src=fallback;
}

// An embedded still remains visible even if the exact outfit image is
// waiting on a cold network request.
export function posterBackdrop(src,avatar){
  const base=portraitSource(avatar);
  return src===base?{}:{'data-poster-kind':'wardrobe',style:{backgroundImage:'url("'+base+'")'}};
}
