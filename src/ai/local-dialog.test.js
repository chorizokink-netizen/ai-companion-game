import test from 'node:test';
import assert from 'node:assert/strict';
import corpus from './local-dialog/topics.json' with {type:'json'};
import {createLocalDialogue,localNameSlot} from './local-dialog.js';
import {gestures,moods} from '../../shared/call-life.mjs';

const storage=()=>{
 const data=new Map();
 return {getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k),data};
};
test('authored corpus covers fifty topics, two voices and 300 distinct replies',()=>{
 assert.equal(new Set(corpus.map(t=>t.id)).size,50);
 const voices=corpus.flatMap(t=>[t.mira,t.marko]);
 assert.ok(voices.every(lines=>lines.length===3&&lines.every(line=>line.includes('?'))));
 assert.equal(new Set(voices.flat()).size,300);
 for(const topic of corpus){
   for(const [gender,cast] of [['male','marko'],['female','mira']]){
     const dialogue=createLocalDialogue(gender,storage());
     const result=dialogue.reply(topic.keywords[0]);
     assert.equal(result.text,topic[cast][0],topic.id);
     assert.ok(moods.includes(result.reaction.mood));
     assert.ok(gestures.includes(result.reaction.gesture));
   }
 }
});
test('varies repeated replies and remembers the last shareable fact without storing it',()=>{
 const local=storage(),dialogue=createLocalDialogue('female',local);
 const replies=[...Array(4)].map(()=>dialogue.reply('Робота').text);
 assert.equal(new Set(replies.slice(0,3)).size,3);
 assert.equal(replies[0],replies[3]);
 dialogue.reply('Я люблю джаз');
 assert.match(dialogue.reply('Пам’ятаєш?').text,/«Я люблю джаз»/u);
 const idle1=dialogue.idle().text,idle2=dialogue.idle().text;
 assert.notEqual(idle1,idle2);
 assert.equal(local.data.size,0);
});
test('asks for name, persists it only when allowed, respects clearing and ignores ordinary answers',()=>{
 const local=storage(),dialogue=createLocalDialogue('female',local);
 assert.match(dialogue.greeting().text,/звертатися/u);
 dialogue.reply('Гаразд');
 assert.equal(local.getItem(localNameSlot),undefined);
 dialogue.reply('Мене звати Олена');
 assert.equal(local.getItem(localNameSlot),'Олена');
 assert.match(createLocalDialogue('male',local).greeting().text,/Олена/u);
 dialogue.clear();
 assert.equal(local.getItem(localNameSlot),undefined);
 const privateDialogue=createLocalDialogue('male',local,false);
 privateDialogue.greeting();
 privateDialogue.reply('Тарас');
 assert.equal(privateDialogue.reply('Як мене звати?').text,'Тебе звати Тарас.');
 assert.equal(local.getItem(localNameSlot),undefined);
});

test('distinguishes pets sleeping and a physical robot from the caller’s sleep and work',()=>{
 const first=(id,cast)=>corpus.find(topic=>topic.id===id)[cast][0];
 for(const [gender,cast] of [['female','mira'],['male','marko']]){
   const reply=phrase=>createLocalDialogue(gender,storage()).reply(phrase).text;
   assert.equal(reply('Кіт заснув на стільці'),first('cats',cast));
   assert.equal(reply('Мій пес нарешті заснув'),first('dogs',cast));
   assert.equal(reply('Мені важко заснути, навіть коли кіт поруч'),first('sleep',cast));
   assert.notEqual(reply('Я зібрала робота'),first('work',cast));
   assert.equal(reply('Розповім про справи на роботі'),first('work',cast));
 }
});
