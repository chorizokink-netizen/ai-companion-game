import {isKnownPortrait} from '../../shared/heroine-config.mjs';
import {isDisabledCompanionAsset} from '../../shared/companions.mjs';

const hash=/^[a-f0-9]{64}$/;
const path=/^media-r6-v3-[a-f0-9]{16}\/$/;
const media=/^[a-z0-9][a-z0-9-]{0,55}\.mp4$/;
const bytes=n=>Number.isSafeInteger(n)&&n>=24&&n<=2*1024*1024;

// This overlay never changes the original state pack, story, or phrase matcher.
export function verifiedV3Meta(release,id,base){
  const row=release?.portraits?.[id];
  return isKnownPortrait(id)&&!isDisabledCompanionAsset(id)&&path.test(release?.path??'')&&row&&
    hash.test(row.sha256)&&bytes(row.bytes)&&row.bytes<28_000
    ? {url:new URL(release.path+id+'/speech.json',base).href,bytes:row.bytes,hash:row.sha256,type:'application/json'}
    : null;
}

export function readVerifiedV3Speech(raw,id,base){
  if(isDisabledCompanionAsset(id))throw Error('Bad V3 speech inventory');
  return parseVerifiedV3Inventory(raw,id,base);
}
// Offline legacy proof checker: parse inventory without serving it.
export function parseVerifiedV3Inventory(raw,id,base){
  if(!isKnownPortrait(id)||raw?.schema!==1||raw.portrait!==id||!Array.isArray(raw.rows)||raw.rows.length!==53)
    throw Error('Bad V3 speech inventory');
  const clips=new Map(),files=new Set();
  for(const [key,file,vb,vs,ab,as] of raw.rows){
    if(!/^[a-z][a-z0-9-]{0,40}$/.test(key)||!media.test(file)||!bytes(vb)||!bytes(ab)||
       !hash.test(vs)||!hash.test(as)||clips.has(key)||files.has(file))throw Error('Bad V3 speech pair');
    files.add(file);
    clips.set(key,{file,url:new URL(file,base).href,bytes:vb,sha256:vs,
      audio:{url:new URL(file.replace(/\.mp4$/,'.m4a'),base).href,type:'audio/mp4',bytes:ab,hash:as}});
  }
  return clips;
}

export function verifiedV3Clip(data,baseClip){
  const clip=data?.get(baseClip.id);
  return clip?.file===baseClip.file?{...baseClip,...clip,revision:'v3'}:null;
}
