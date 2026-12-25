// Build-time projection of the single configured inventory. Only selection
// text reaches the call player; IDs/tags, duplicate checks and review metadata
// stay in the source/build process, not in every browser call.
import {heroineDialogueProfile} from '../../shared/heroine-dialogue-profile.mjs';
import {transientScenarioBank} from './heroine-scenario-bank.mjs';
export function heroineRuntimeProfile(){
 const {id,signed,direct,additional,scenario,preferred,fixedIdentity}=heroineDialogueProfile();
 const packed=Object.fromEntries(Object.entries(scenario).map(([key,lines])=>[key,JSON.stringify(lines)]));
 return Object.freeze({id,signed,direct,additional,scenario:transientScenarioBank(packed),preferred,fixedIdentity});
}
