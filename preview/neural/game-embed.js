import {companionPortraits} from '../../shared/companion-roster.mjs';

/** The public preview is standalone, even with query params, unless the
 * actual caller is a same-origin frame that has passed the game entry gate. */
export function embeddedGame(host=window){
  const search=new URLSearchParams(host.location.search);
  const inactive={enabled:false,authorized:false,face:null,fallback3D:false,send(){}};
  if(search.get('game')!=='1'||host.parent===host||!['https:','http:'].includes(host.location.protocol))return inactive;
  try{if(host.parent.location.origin!==host.location.origin)return inactive;}
  catch{return inactive;}
  let authorized=false;
  try{authorized=host.localStorage.getItem('tykho:age')==='true'&&host.localStorage.getItem('tykho:ageDenied')!=='true';}catch{}
  const requested=search.get('face');
  const face=companionPortraits.includes(requested)?requested:null;
  return {
    enabled:true,authorized,face,fallback3D:authorized&&search.get('fallback')==='3d',
    send(name){host.parent.postMessage({type:'tykho:video-'+name},host.location.origin);},
  };
}
