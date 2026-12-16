// The same approved cast image is used by the inline shell and React.
let posters;
export function portraitSource(avatar){
  const gender=avatar?.gender==='male'?'male':'female';
  if(!posters){
    try{posters=JSON.parse(document.getElementById('boot-posters').textContent)}catch{}
  }
  return posters?.[gender]??new URL('status/review/avatars-v10/'+(gender==='male'?'marko':'mira')+'-front.jpg',document.baseURI).href;
}
