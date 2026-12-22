import {isDisabledCompanionAsset} from '../../shared/companions.mjs';

export function disabledCompanionMedia(url){
 try{return isDisabledCompanionAsset(decodeURIComponent(new URL(url).pathname));}
 catch{return true;}
}
