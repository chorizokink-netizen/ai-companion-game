// Keeps the last exact preset only, not a growing gallery or any remote data.
import {normalizeShellAvatar} from './shell-companion.js';

const key='tykho:startup-portrait';
const validStyles=['crop','sweep','bob','tied'];
function selection(avatar){
  avatar=normalizeShellAvatar(avatar);
  const gender=avatar?.gender==='male'?'male':'female';
  const hair=validStyles.includes(avatar?.hair)?avatar.hair:(gender==='male'?'crop':'bob');
  return [gender,hair,avatar?.outfit||'home',avatar?.skin||'#bd8366',avatar?.hairColor||'#422921',avatar?.clothes||'#8d9474'];
}
export function portraitKey(avatar){return selection(avatar).join(':')}
export function portraitSource(avatar){
  try{
    const saved=JSON.parse(localStorage.getItem(key));
    if(saved?.selection===portraitKey(avatar)&&/^data:image\/webp;base64,/.test(saved.url)&&saved.url.length<=80023)return saved.url;
  }catch{}
  const [gender,hair]=selection(avatar);
  try{
    const embedded=JSON.parse(document.getElementById('boot-posters').textContent);
    return embedded[gender+'-'+hair];
  }catch{return undefined}

}
export function storePortrait(avatar,canvas){
  // Do not save an archived Marko frame under the live Mira profile key.
  if(normalizeShellAvatar(avatar)!==avatar)return;
  try{
    const small=document.createElement('canvas');
    small.width=240;
    small.height=Math.round(240*canvas.height/canvas.width);
    if(!small.height)return;
    small.getContext('2d').drawImage(canvas,0,0,small.width,small.height);
    for(const quality of [.84,.73,.60]){
      const url=small.toDataURL('image/webp',quality);
      if(!url.startsWith('data:image/webp;base64,'))return;
      if(url.length<=80023){
        localStorage.setItem(key,JSON.stringify({selection:portraitKey(avatar),url}));
        return;
      }
    }
  }catch{}
}
