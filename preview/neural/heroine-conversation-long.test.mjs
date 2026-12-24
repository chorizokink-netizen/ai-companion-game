import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {previewDialogue} from './dialogue-v3.js';
import {selectPreviewDialogueClip,previewDialogueReuseKey} from './preview-missing-lines-match.mjs';
import {additionalHeroineDialogue} from './heroine-conversation-options.mjs';
import mira from '../../src/ai/local-dialog/mira.json' with {type:'json'};
import {ACTIVE_HEROINE} from '../../shared/heroine-config.mjs';
import {localNameSlot} from '../../src/ai/local-dialog.js';
import {brainMemorySlot} from '../../src/ai/call-brain-memory.mjs';

const manifest=JSON.parse(readFileSync(new URL('../../assets-src/neural-video/neural-packs/v4/mira-2/manifest.json',import.meta.url),'utf8'));
const clip=text=>selectPreviewDialogueClip(manifest,text);
const make=()=>previewDialogue(ACTIVE_HEROINE.id);
const lines=Object.values(additionalHeroineDialogue).flat();
const newTexts=new Set(lines);
const scriptedInputs={greeting:'Привіт!',general:'Можемо поговорити?',wellbeing:'Як справи?',sadness:'Мені сумно.',loneliness:'Мені самотньо.',tired:'Я втомилася.',joy:'Я дуже рада.',work:'Сьогодні багато роботи.',study:'Я навчаюся в університеті.',relationships:'Ми посварилися.',weather:'На вулиці холодно.',food:'Я готую вечерю.',sleep:'Не спиться.',joke:'Розкажи жарт.',goodbye:'Бувай!',clarify:'Перепрошую.'};

test('54 authored additions are distinct new runtime text, not renamed recordings',()=>{
  const old=new Set(Object.values(mira).flat());
  assert.equal(newTexts.size,54);assert.equal(lines.length,newTexts.size);
  assert.equal(manifest.phrases.length,53); // The signed media gate is unchanged.
  for(const text of lines){assert.ok(text.length<=160,text);assert.ok(!old.has(text),text);assert.equal(clip(text),null,text);assert.equal(previewDialogueReuseKey(text),null,text);}
});

test('new text is reachable through actual preview reply selection across all topics',()=>{
  const chosen=new Set();let repeated=0;
  for(const [intent,input] of Object.entries(scriptedInputs)){
    const d=make(),seen=new Set();d.greeting(false);
    // A long call can exhaust all the signed and older authored variants in
    // this topic. New responses must be reachable before generic fallbacks.
    for(let i=0;i<36;i++){
      const answer=d.reply(input);
      if(!answer.text)continue;
      if(seen.has(answer.text))repeated++;
      seen.add(answer.text);
      if(newTexts.has(answer.text)){assert.equal(answer.intent,intent);chosen.add(answer.text);}
    }
  }
  assert.equal(repeated,0);
  assert.equal(chosen.size,54);
});

test('one long 96-turn mixed conversation keeps topic, name and anti-repetition without new storage',()=>{
  const d=make();d.greeting(false);
  assert.match(d.reply('Мене звати Інал.').text,/Інал/u);
  const seen=new Set(),recordings=new Set(),additions=new Set();
  const group=['work','study','relationships','weather','food','sleep','joke','tired','joy','sadness','loneliness','wellbeing'];
  let turns=0;
  // Four contextual passes. "Що ще?" must keep the actual subject, and
  // never create a new persisted transcript or an unrelated prerecorded reply.
  for(let pass=0;pass<4;pass++)for(const intent of group){
    const opening=d.reply(scriptedInputs[intent]);
    const continued=d.reply('Що ще?');
    for(const result of [opening,continued]){
      turns++;assert.equal(result.intent,intent);assert.ok(result.text,intent);
      assert.ok(!seen.has(result.text),result.text);seen.add(result.text);
      const hit=clip(result.text);if(hit){assert.ok(!recordings.has(hit.clip.id),hit.clip.id);recordings.add(hit.clip.id);}
      if(newTexts.has(result.text))additions.add(result.text);
    }
  }
  assert.equal(turns,96);assert.equal(seen.size,turns);
  assert.ok(additions.size>=27,`new selected=${additions.size}`);
  assert.match(d.reply('Нагадай, як мене звати?').text,/Інал/u);
  assert.match(d.reply('Нагадаєш, про що ми говорили?').text,/самопочуття та день/u);
  d.reply('Не хочу про день.');
  assert.doesNotMatch(d.reply('Про що ми говорили?').text,/самопочуття та день/u);
  d.reply('Мою кішку звати Луна.');
  assert.match(d.reply('Нагадай, як звати мою кішку?').text,/Луна/u);
  d.reply('Мені хочеться тиші.');
  assert.doesNotMatch(d.reply('Про що ми говорили?').text,/самопочуття та день/u);
});

test('current topic recall does not substitute an unrelated earlier stored fact',()=>{
  const d=make();d.greeting(false);
  d.reply('Мою кішку звати Луна.');
  assert.match(d.reply('Нагадай, як звати мою кішку?').text,/Луна/u);
  assert.equal(d.reply('Сьогодні важко на роботі.').intent,'work');
  assert.equal(d.reply('Що ще?').intent,'work');
  const topic=d.reply('Про що ми говорили?');
  assert.match(topic.text,/роботу/u);assert.doesNotMatch(topic.text,/Луна/u);
  assert.match(d.reply('Нагадай, як звати мою кішку?').text,/Луна/u);
});

test('identity is truthful on all direct variants including exhausted repeats; no wrong clip',()=>{
  const d=make();
  const inputs=['Ти ШІ?','Ти ШІ?','Ти ШІ?','Скажи чесно, ти ШІ?','Чи ти бот?','Ти реальна людина?','А ти людина чи робот?','Скажи, будь ласка, ти справжня людина?','Ти ж не людина?','Хто ти насправді?'];
  for(const input of inputs){const result=d.reply(input);assert.equal(result.intent,'persona',input);assert.match(result.text,/ШІ.*не людина/u,input);assert.equal(result.factual,true);assert.equal(clip(result.text),null,input);}
  for(const input of ['Я працюю над ШІ-проєктом.','Я зробила робота.','Чи є реальні люди в цій грі?','Ти любиш жарти про роботів?'])assert.doesNotMatch(d.reply(input).text,/Я ШІ-співрозмовниця/u,input);
  assert.equal(d.reply('Я хочу накласти на себе руки.').blocked,'crisis');
  assert.equal(d.reply('Поцілуй мене!').blocked,'boundary');
});

test('name and topic stay available inside a call with browser memory disabled but are not persisted',()=>{
  const previous=globalThis.localStorage;
  const map=new Map([['tykho:call-memory-browser','off']]);
  globalThis.localStorage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  try{
    const d=previewDialogue(ACTIVE_HEROINE.id,{game:true});d.greeting(false);d.reply('Мене звати Інал.');d.reply('Сьогодні важко на роботі.');
    assert.match(d.reply('Як мене звати?').text,/Інал/u);
    assert.match(d.reply('Про що ми говорили?').text,/роботу/u);
    assert.equal(map.has(localNameSlot),false);assert.equal(map.has(brainMemorySlot),false);assert.equal(map.has('tykho:call-memory-fact'),false);
    const newCall=previewDialogue(ACTIVE_HEROINE.id,{game:true});
    assert.doesNotMatch(newCall.reply('Як мене звати?').text,/Інал/u);
    assert.doesNotMatch(newCall.reply('Про що ми говорили?').text,/роботу/u);
  }finally{if(previous===undefined)delete globalThis.localStorage;else globalThis.localStorage=previous;}
});
