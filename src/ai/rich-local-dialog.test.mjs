import test from 'node:test';
import {equal,deepEqual,match,ok} from 'node:assert/strict';
import {MARKO_ENABLED} from '../../shared/companions.mjs';
import archivedMarko from './local-dialog/marko.json' with {type:'json'};
import {createRichLocalDialogue,richCorpora} from './rich-local-dialog.mjs';
import {detectRichIntent} from './call-dialog-intent.mjs';
import {spokenEmotion} from '../call-emotions.js';
import {localNameSlot} from './local-dialog.js';
import {piperStyleForMood,piperStyle,readPiperStyle} from './piper-style.mjs';

const fixed=()=>Date.UTC(2026,11,17,14);
const storage=()=>{
 const data=new Map();
 return {data,getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
};
const create=(gender='female',store=null,enabled=false)=>createRichLocalDialogue(gender,store,enabled,{now:fixed});

test('each Ukrainian persona has at least 300 authored, distinct, short answers',()=>{
 const all=[];
 for(const voice of [richCorpora.mira,archivedMarko]){
   const replies=Object.values(voice).flat();
   ok(replies.length>=300);
   equal(new Set(replies.map(t=>t.toLocaleLowerCase('uk'))).size,replies.length);
   for(const line of replies){
     ok(line.length<=190&&/[.!?…]$/u.test(line),line);
     ok((line.match(/[.!?…]+(?:\s|$)/gu)??[]).length<=2,line);
     ok(!/[ыэъё]|(?<!\p{L})(?:привет|конечно|спасибо|хорошо|сегодня)(?!\p{L})/iu.test(line),line);
   }
   all.push(...replies);
 }
 equal(new Set(all).size,all.length,'no shared stock copy between the two corpora');
});

test('archived Marko corpus is unselected when its flag is off',()=>{
 deepEqual(Object.keys(richCorpora),MARKO_ENABLED?['mira','marko']:['mira']);
 const greeting=create('male').greeting().text;
 if(MARKO_ENABLED)match(greeting,/Марко/u);
 else equal(greeting,create('female').greeting().text);
});

test('one call avoids audible repeats across repeated triggers and intent changes',()=>{
 for(const gender of ['female','male']){
   const dialogue=create(gender);
   dialogue.greeting();
   const phrases=['Мені дуже самотньо сьогодні.','Ура! Я щаслива.','Що приготувати на вечерю?','Сьогодні ллє дощ.','Як справи?'];
   const picked=[];
   for(let i=0;i<16;i++)for(const utterance of phrases)picked.push(dialogue.reply(utterance).text);
   ok(picked.every(Boolean));
   equal(new Set(picked).size,picked.length);
 }
});

test('keeps name and five scoped facts, supports corrections and only persists the opt-in slots',()=>{
 const session=storage(),dialogue=create('female',session);
 dialogue.greeting();
 dialogue.reply('Мене звати Олена.');
 dialogue.reply('Мою кішку звати Луна.');
 dialogue.reply('Мій велосипед зелений.');
 dialogue.reply('Мій улюблений десерт — чизкейк.');
 dialogue.reply('У мене завтра співбесіда.');
 dialogue.reply('Я люблю джаз.');
 match(dialogue.reply('А нагадаєш, як мене звати?').text,/Олена/u);
 match(dialogue.reply('Нагадай, як звати мою кішку?').text,/Луна/u);
 match(dialogue.reply('Якого кольору мій велосипед?').text,/зелений/u);
 match(dialogue.reply('Який мій улюблений десерт?').text,/чизкейк/u);
 match(dialogue.reply('Коли в мене співбесіда?').text,/завтра/u);
 dialogue.reply('Мій велосипед тепер не зелений, а синій.');
 match(dialogue.reply('Якого кольору мій велосипед?').text,/синій/u);
 equal(dialogue.facts().length,5);
 equal(session.data.size,0);
 dialogue.clear();
 equal(dialogue.facts().length,0);
 equal(dialogue.profile().name,'');
 const allowed=create('male',session,true);
 allowed.greeting();allowed.reply('Тарас');
 equal(session.getItem(localNameSlot),'Тарас');
});

test('does not store sensitive or guessed values and clarifies uncertain inputs',()=>{
 const dialogue=create();
 dialogue.reply('Я планую змінити пароль.');
 dialogue.reply('Я люблю коли мені дзвонять на телефон.');
 dialogue.reply('Який мій улюблений десерт?');
 deepEqual(dialogue.facts(),[]);
 equal(detectRichIntent('Кіт спить на стільці.'),'general');
 equal(detectRichIntent('Я зібрала робота.'),'general');
 match(dialogue.reply('Я зібрала робота.').text,/робот/u);
});

test('the same dialogue mood drives prosody and Rocketbox emotion',()=>{
 const dialogue=create();
 for(const [input,mood,kind] of [
  ['Мені дуже самотньо сьогодні.','sad','empathy'],
  ['Ура! Я щаслива.','happy','joy'],
 ]){
   const {text,reaction}=dialogue.reply(input);
   equal(reaction.mood,mood);
   equal(reaction.voiceStyle,piperStyleForMood(mood));
   equal(spokenEmotion(text,reaction.mood,reaction.voiceStyle),kind);
 }
 equal(dialogue.reply('Це було несподівано.').reaction.mood,'surprised');
 equal(dialogue.reply('Як гадаєш, що обрати?').reaction.mood,'thinking');
 equal(readPiperStyle('invalid-or-untrusted'),undefined);
 ok(piperStyle('sad').gain<piperStyle('happy').gain);
});

test('recalls a prior opt-in conversational detail even before the caller shares a name',()=>{
 const dialogue=create();
 const {text}=dialogue.greeting({kind:'event',text:'Завтра я піду в кіно',updatedAt:fixed()-86400_000});
 match(text,/Минулого разу.*кіно/u);
 match(text,/Як до тебе звертатися/u);
 equal(dialogue.profile().awaitingName,true);
});

test('does not turn a capitalized topic word into the caller’s name',()=>{
 for(const gender of ['female','male']){
   const dialogue=create(gender);
   dialogue.greeting();
   dialogue.reply('Як мене звати?');
   dialogue.reply('Новини.');
   equal(dialogue.profile().name,'');
   const unknown=dialogue.reply('Як мене звати?');
   match(unknown.text,/не знаю/u);
 }
});

test('direct factual recall remains true after distinct phrasings are exhausted',()=>{
 for(const gender of ['female','male']){
   const dialogue=create(gender);
   dialogue.greeting();
   dialogue.reply('Мене звати Павло.');
   dialogue.reply('Мого кота звати Піксель.');
   for(let i=0;i<8;i++){
     match(dialogue.reply('Як мене звати?').text,/Павло/u);
     match(dialogue.reply('Нагадай, як звати мого кота?').text,/Піксель/u);
   }
 }
});
