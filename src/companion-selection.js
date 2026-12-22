import {companionFamily,companionGender,isCompanionEnabled} from '../shared/companion-roster.mjs';

export const avatarStorageKey='tykho:avatar';

// Explicitly migrate only the selected companion; a disabled Marko preset must
// not leak its hair, name, model, or poster into a Mira call. Keep other storage.
export function activeAvatarSelection(value){
  const family=companionFamily(value?.gender);
  if(!family)return null;
  if(!isCompanionEnabled(family))return {gender:companionGender(family),hair:'bob',outfit:'sport'};
  const gender=companionGender(family);
  return value.gender===gender?value:{...value,gender};
}

export function readActiveAvatar(storage){
  try{
    const previous=JSON.parse(storage?.getItem(avatarStorageKey)??'null');
    const active=activeAvatarSelection(previous);
    if(active&&active!==previous){
      try{storage.setItem(avatarStorageKey,JSON.stringify(active));}catch{}
    }
    return active;
  }catch{return null;}
}
