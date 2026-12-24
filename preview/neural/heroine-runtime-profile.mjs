// Build-time projection of the single configured inventory. Only selection
// text reaches the call player; IDs/tags, duplicate checks and review metadata
// stay in the source/build process, not in every browser call.
import {heroineDialogueProfile} from '../../shared/heroine-dialogue-profile.mjs';
export function heroineRuntimeProfile(){
 const {id,signed,direct,additional,scenario,preferred,fixedIdentity}=heroineDialogueProfile();
 return Object.freeze({id,signed,direct,additional,scenario,preferred,fixedIdentity});
}
