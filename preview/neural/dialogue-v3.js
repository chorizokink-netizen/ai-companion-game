import {createRichLocalDialogue} from '../../src/ai/rich-local-dialog.mjs';
import {brainMemorySlot,brainMemoryPreference,readBrainFacts,rememberBrainFacts} from '../../src/ai/call-brain-memory.mjs';
import {localNameSlot} from '../../src/ai/local-dialog.js';
import {browserCallFact,recallCallFact} from '../../shared/call-life.mjs';
import {nightOpening} from '../../src/night-call.js';
import {safetyFor,safetyRegion} from '../../src/ai/companion.js';
import {dialogueIntent} from '../../server/dialogue-copy.mjs';
import {ACTIVE_HEROINE,isConfiguredHeroine} from '../../shared/heroine-config.mjs';
import {signedUkrainianDialogue} from './heroine-signed-dialogue.mjs';

const previewPrefix='tykho-preview:dialogue:';
const storage=(prefix)=>({
  getItem(key){try{return localStorage.getItem(prefix+key);}catch{return null;}},
  setItem(key,value){try{localStorage.setItem(prefix+key,value);}catch{}},
  removeItem(key){try{localStorage.removeItem(prefix+key);}catch{}}
});
const localPreference='tykho:call-memory-browser';
function loadFact(state,key){try{return JSON.parse(state.getItem(key)??'null');}catch{return null;}}
export function previewDialogue(portrait,{game=false}={}){
  const gender=portrait.startsWith('marko')?'male':'female';
  const state=storage(game?'':previewPrefix);
  const factSlot=game?'tykho:call-memory-fact':'last-event';
  const browser=()=>!game||state.getItem(localPreference)!=='off';
  const enabled=()=>browser()&&state.getItem(brainMemoryPreference)==='on';
  let remembered,details,dialogue;
  function refresh(){
    if(!dialogue||remembered!==browser()||(game&&details!==enabled())){
      remembered=browser();details=enabled();
      dialogue=createRichLocalDialogue(gender,state,remembered,{initialFacts:details?readBrainFacts(state):[],speechAlternatives:isConfiguredHeroine(portrait)&&ACTIVE_HEROINE.speech.dialogue==='signed-uk'?signedUkrainianDialogue:null});
    }
    return dialogue;
  }
  refresh();
  return {
    gender,enabled,
    setMemory(value){
      if(!value){
        if(!game)this.clear();
        else {state.removeItem(brainMemorySlot);dialogue.clearFacts();}
        state.setItem(brainMemoryPreference,'off');return;
      }
      if(browser())state.setItem(brainMemoryPreference,'on');
    },
    clear(){
      refresh().clear();state.removeItem(localNameSlot);state.removeItem(factSlot);state.removeItem(brainMemorySlot);
    },
    greeting(night){
      const current=refresh(),prior=(game?browser():enabled())?loadFact(state,factSlot):null;
      const result=current.greeting(prior);
      if(night){
        if(!current.profile().name&&!prior)result.text=gender==='male'?'Не спиться? Я Марко, а тебе як звати?':'Не спиться? Як до тебе звертатися?';
        else if(game)result.text=nightOpening(result.text,'uk');
      }
      return result;
    },
    check(text){return safetyFor(text,'uk',safetyRegion('auto',globalThis.navigator?.languages));},
    reply(text){
      const blocked=this.check(text);
      if(blocked)return {text:blocked.reply,intent:'safety',blocked:blocked.type};
      if(['flirt','hostility'].includes(dialogueIntent(text)))
        return {text:'Змінимо тему? Можемо просто поговорити про твій день.',intent:'safety',blocked:'boundary'};
      const current=refresh(),result=current.reply(text);
      if(enabled()&&result.factsChanged)rememberBrainFacts(state,current.facts());
      if(game&&browser()){
        const fact=browserCallFact(text),prior=loadFact(state,factSlot);
        if(fact&&!(fact.kind==='name'&&prior&&prior.kind!=='name'&&recallCallFact(prior,'uk')))
          state.setItem(factSlot,JSON.stringify(fact));
      }else if(!game&&enabled()){
        const fact=browserCallFact(text);
        if(fact?.kind==='event')state.setItem(factSlot,JSON.stringify(fact));
      }
      return result;
    }
  };
}
