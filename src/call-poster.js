import {savedTop} from './call-top-options.js';
import {savedHair} from './call-hair-catalog.js';

// The same approved cast image is used by the inline shell and React.
let posters;
export function portraitSource(avatar){
  const gender=avatar?.gender==='male'?'male':'female';
  if(!posters){
    try{posters=JSON.parse(document.getElementById('boot-posters').textContent)}catch{}
  }
  return posters?.[gender]??new URL('avatars/'+(gender==='male'?'marko':'mira')+'-poster.webp',document.baseURI).href;
}

let wardrobePosters;
export function callPortrait(avatar, top, hair) {
  const gender=avatar?.gender==='male'?'male':'female';
  if(!wardrobePosters){
    try{wardrobePosters=JSON.parse(document.getElementById('boot-plan').textContent).wardrobePosters??{}}catch{}
  }
  const base=portraitSource(avatar);
  const key=[gender,top??savedTop(gender),hair??savedHair(gender)??'default'].join(':');
  const file=avatar&&wardrobePosters?.[key];
  return {kind:file?'wardrobe':'base',base,src:file?new URL(file,document.baseURI).href:base};
}

export function restoreBasePoster(event) {
  const img=event.currentTarget;
  const base=img.dataset.basePoster;
  if(base&&img.src!==base){
    img.dataset.posterKind='base';
    img.src=base;
  }
}
