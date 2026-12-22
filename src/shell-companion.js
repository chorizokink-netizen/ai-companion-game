import {getEnabledCompanionSex,MARKO_ENABLED} from '../shared/companions.mjs';
import {initialAvatar} from './content.js';
import {personaFor} from '../shared/persona.mjs';

// Keep existing profile slots on disk for re-enabling, but never let a
// previously saved Marko enter the splash, preloader, call or settings.
export const enabledCompanionSexes=Object.freeze(MARKO_ENABLED?['female','male']:['female']);

export function storedCompanionSex(avatar){
 return ['female','male'].includes(avatar?.gender)?getEnabledCompanionSex(avatar.gender):null;
}

export function shellAvatar(gender,language,rocketbox){
 const value=getEnabledCompanionSex(gender);
 return {...initialAvatar,gender:value,rocketbox,hair:value==='male'?'crop':'bob',outfit:'sport',name:personaFor(value,language).name};
}

export function normalizeShellAvatar(avatar,language='uk'){
 if(!avatar||avatar.gender!=='male'||MARKO_ENABLED)return avatar;
 return shellAvatar('female',language,avatar.rocketbox);
}
