import {isCallValueSlot} from './facts.mjs';
import { recallCallFact } from '../../shared/call-life.mjs';
import { isSafeFact } from '../../shared/profile-facts.mjs';

export const validCallId = id => typeof id === 'string' && /^[a-f0-9]{32}$/u.test(id);
const TTL = 30 * 60_000;
const LIMIT = 256;
const RECENT = 7 * 86400_000;
const greeting = /^(?:(?:привіт|вітаю|доброго дня|добрий (?:день|вечір|ранок)|hello|hi|hey|cześć|dzień dobry)[!?. ,]*|(?:як (?:ти|справи)|how are you|co słychać)[!?\. ]*){1,2}$/iu;
const interview = /співбесід|\binterview\b|rozmow\p{L}* (?:o pracę|kwalifikacyjn)/iu;

// Keep only structured self-disclosures in RAM while the call is open.
export function callSessions(now = Date.now) {
  const calls = new Map();
  const idFor = (owner,id) => owner + ':' + id;
  const evictExpired = () => {
    const since = now()-TTL;
    for (const [k,v] of calls) if (v.updated < since) calls.delete(k);
  };
  return {
    sweep:evictExpired,
    active(owner,id) {
      evictExpired();
      const k=idFor(owner,id);
      let value=calls.get(k);
      if (!value) {
        if (calls.size >= LIMIT) return null;
        value={owner,updated:now(),facts:[],greeted:false,ended:false};
        calls.set(k,value);
      }
      value.updated=now();
      return value;
    },
    finish(owner,id,persist) {
      const value=this.active(owner,id);
      if (!value || value.ended) return [];
      const facts=value.facts;
      persist(facts);
      value.ended=true; // retry and late-arriving turns cannot regrow a finalized call
      value.facts=[];
      return facts;
    },
    discard(owner) {
      for (const value of calls.values()) if (value.owner===owner) {
        value.facts=[];
        value.ended=true;
      }
    },
    add(value,fresh) {
      const updatedAt=now();
      for (const fact of fresh) {
        const onePerKind=['mood','name'].includes(fact.kind)||isCallValueSlot(fact.kind);
        value.facts=value.facts.filter(f=>f.kind!==fact.kind || (!onePerKind && f.text.toLowerCase()!==fact.text.toLowerCase()));
        value.facts.push({...fact,updatedAt:fact.updatedAt??updatedAt});
      }
      if (value.facts.length>12) {
        const fixed=value.facts.filter(f=>['mood','name'].includes(f.kind));
        value.facts=[...fixed,...value.facts.filter(f=>!['mood','name'].includes(f.kind)).slice(-(12-fixed.length))];
      }
    },
  };
}

export function recentCallCue(message, facts, language, now = Date.now()) {
  const opening=greeting.test(message.trim());
  const recent = facts.filter(f=>now-f.updatedAt<=RECENT && isSafeFact(f.text));
  const details = recent.filter(f=>['plan','event'].includes(f.kind));
  const detail = details.find(f=>interview.test(f.text)) ?? details[0];
  if (detail && interview.test(detail.text)) {
    const text={uk:'Привіт! Як там співбесіда?',pl:'Cześć! Co słychać w sprawie rozmowy o pracę?',en:'Hi! Any news about the interview?'}[language];
    return {kind:detail.kind,text:detail.text,...(opening ? {reply:text} : {})};
  }
  if (detail) {
    const topics=[
      [/іспит|\bexam\b|egzamin/iu, {uk:'Як там іспит?',pl:'Co słychać w sprawie egzaminu?',en:'Any news about the exam?'}],
      [/кіно|фільм|\b(?:movie|cinema)\b|kino/iu, {uk:'Вдалося вибратися в кіно?',pl:'Udało ci się wybrać do kina?',en:'Did you make it to the cinema?'}],
      [/переїзд|переїж|moved|moving|przeprowadz/iu, {uk:'Як справи з переїздом?',pl:'Jak tam przeprowadzka?',en:'How’s the move going?'}],
    ];
    const q=topics.find(([re])=>re.test(detail.text))?.[1][language];
    return {kind:detail.kind,text:detail.text,...(opening ? {reply:q || recallCallFact(detail,language,now) || undefined} : {})};
  }
  const fact=recent.find(f=>f.kind==='interest'||f.kind==='mood') ?? recent.find(f=>f.kind==='name');
  const reply=opening&&recallCallFact(fact,language,now);
  return fact ? {kind:fact.kind,text:fact.text,...(reply?{reply}:{})} : undefined;
}
