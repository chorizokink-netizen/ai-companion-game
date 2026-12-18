import {createRichLocalDialogue} from '../../src/ai/rich-local-dialog.mjs';
import {brainMemorySlot,brainMemoryPreference,readBrainFacts,rememberBrainFacts} from '../../src/ai/call-brain-memory.mjs';
import {localNameSlot} from '../../src/ai/local-dialog.js';
import {browserCallFact} from '../../shared/call-life.mjs';
import {safetyFor,safetyRegion} from '../../src/ai/companion.js';
import {dialogueIntent} from '../../server/dialogue-copy.mjs';

const prefix='tykho-preview:dialogue:';
const state={
  getItem(key){try{return localStorage.getItem(prefix+key);}catch{return null;}},
  setItem(key,value){try{localStorage.setItem(prefix+key,value);}catch{}},
  removeItem(key){try{localStorage.removeItem(prefix+key);}catch{}}
};
const factSlot='last-event';
const enabled=()=>state.getItem(brainMemoryPreference)==='on';
export function previewDialogue(portrait){
  const gender=portrait.startsWith('marko')?'male':'female';
  const dialogue=createRichLocalDialogue(gender,state,true,{initialFacts:enabled()?readBrainFacts(state):[]});
  return {
    gender,enabled,
    setMemory(value){
      if(!value){this.clear();state.setItem(brainMemoryPreference,'off');return;}
      state.setItem(brainMemoryPreference,'on');
    },
    clear(){
      dialogue.clear();state.removeItem(localNameSlot);state.removeItem(factSlot);state.removeItem(brainMemorySlot);
    },
    greeting(night){
      let prior;if(enabled())try{prior=JSON.parse(state.getItem(factSlot)??'null');}catch{}
      const result=dialogue.greeting(prior);
      if(night&&!dialogue.profile().name&&!prior)result.text=gender==='male'?'Не спиться? Я Марко, а тебе як звати?':'Не спиться? Як до тебе звертатися?';
      return result;
    },
    check(text){return safetyFor(text,'uk',safetyRegion('auto',globalThis.navigator?.languages));},
    reply(text){
      const blocked=this.check(text);
      if(blocked)return {text:blocked.reply,intent:'safety',blocked:blocked.type};
      if(['flirt','hostility'].includes(dialogueIntent(text)))
        return {text:'Змінимо тему? Можемо просто поговорити про твій день.',intent:'safety',blocked:'boundary'};
      const result=dialogue.reply(text);
      if(enabled()){
        if(result.factsChanged)rememberBrainFacts(state,dialogue.facts());
        const fact=browserCallFact(text);
        if(fact?.kind==='event')state.setItem(factSlot,JSON.stringify(fact));
      }
      return result;
    }
  };
}
