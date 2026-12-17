import {isSafeFact} from '../../shared/profile-facts.mjs';
import {isCrisis,isSexual,isUnderage} from '../policy.mjs';

// Fifty conversational words, not names or pre-filled answers.
export const commonCallWords = Object.freeze(
  ('привіт дякую будь ласка добре гаразд сьогодні завтра вчора зараз ' +
   'потім ранку ввечері день час розкажи нагадай пам’ятаєш звати ім’я ' +
   'кішка собака кличка улюбленець місто місце вулиця зустріч співбесіда робота ' +
   'план поїздка прогулянка фільм музика книжка малювання гра чай кава ' +
   'десерт пиріг вечеря сніданок улюблений подобається хочу думаю почуваюся розмова').split(' ')
);
const buckets=new Set(['name','call_pet','city','call_dessert','call_bike','interest']);
const lexicalValue=/^[\p{L}\p{M}’'ʼ-]+(?: [\p{L}\p{M}’'ʼ-]+){0,4}$/u;
export function callSttPrompt(facts=[]){
 const extras=new Map();
 for(const kind of buckets){
   for(const fact of facts){
     if(extras.size>=6)break;
     if(fact.kind!==kind||typeof fact.text!=='string')continue;
     const text=fact.text.normalize('NFKC').trim().replace(/ +/gu,' ');
     if(text.length<2||text.length>45||!lexicalValue.test(text)||!isSafeFact(text)||
        isCrisis(text)||isSexual(text)||isUnderage(text))continue;
     const value=kind==='call_pet'?('кішка або собака '+text):text;
     extras.set(value.toLocaleLowerCase('uk'),value);
     if(kind!=='interest')break;
   }
 }
 // Keep the preferred spellings at the end if Whisper trims its prompt token budget.
 return [...commonCallWords,...extras.values()].join(', ')+'.';
}
