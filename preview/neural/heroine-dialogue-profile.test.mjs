import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ACTIVE_HEROINE,heroineVoiceFiles} from '../../shared/heroine-config.mjs';
import {heroineDialogueProfile} from '../../shared/heroine-dialogue-profile.mjs';
import {heroineRuntimeProfile} from './heroine-runtime-profile.mjs';
import {previewDialogue} from './dialogue-v3.js';
import {selectPreviewDialogueClip,previewDialogueReuseKey} from './preview-missing-lines-match.mjs';
import mira from '../../src/ai/local-dialog/mira.json' with {type:'json'};
import signed from '../../shared/heroine-signed-uk.json' with {type:'json'};
const profile=heroineDialogueProfile();
const normalize=text=>text.normalize('NFKC').toLocaleLowerCase('uk').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const manifest=JSON.parse(readFileSync(new URL('../../assets-src/neural-video/neural-packs/v4/mira-2/manifest.json',import.meta.url),'utf8'));
const inputs={badDay:['У мене був поганий день.','sadness'],lonelyEvening:['Мені самотньо ввечері.','loneliness'],morningGreeting:['Доброго ранку!','greeting'],joke:['Розкажи новий жарт.','joke'],heroineDay:['Як минув твій день, Міро?','wellbeing'],importantEvent:['Підтримай мене перед важливою справою.','work'],nightGoodbye:['Доброї ночі, Міро.','goodbye']};
test('one configured 180-entry inventory preserves exact signed 53, prior text, and 63 unique new scenario texts',()=>{
 const recorded=profile.entries.filter(x=>x.kind==='recorded');
 assert.deepEqual(recorded.map(({kind,...row})=>row),signed);
 assert.equal(profile.entries.length,180);assert.equal(profile.entries.filter(x=>x.kind==='text').length,127);
 assert.equal(new Set(profile.entries.map(x=>normalize(x.text))).size,180);
 assert.equal(new Set(profile.entries.map(x=>x.id)).size,180);
 const scenarios=profile.entries.filter(x=>x.group==='scenario');assert.equal(scenarios.length,63);
 const old=new Set([...profile.entries.filter(x=>x.group!=='scenario').map(x=>x.text),...Object.values(mira).flat()].map(normalize));
 for(const row of scenarios){assert(!old.has(normalize(row.text)),row.text);assert(row.text.length<=160);assert.equal(selectPreviewDialogueClip(manifest,row.text),null,row.text);assert.equal(previewDialogueReuseKey(row.text),null,row.text);}
 assert.equal(ACTIVE_HEROINE.speech.recordedGoal,113);assert.equal(ACTIVE_HEROINE.voice.speakerId,0);
 assert(heroineVoiceFiles.every(x=>typeof x==='string'));
});
test('63 new scenarios selectable in one real preview planner with remembered name, no repeats, and factual AI identity',()=>{
 const d=previewDialogue(ACTIVE_HEROINE.id);d.greeting(false);
 d.reply('Мене звати Олена.');d.reply('Мою кішку звати Луна.');
 const seen=new Set();
 for(let round=0;round<9;round++)for(const [key,[input,intent]] of Object.entries(inputs)){
  const answer=d.reply(input);assert.equal(answer.intent,intent,`${key}: ${answer.text}`);assert(profile.scenario[key].includes(answer.text),`${key}: ${answer.text}`);assert(!seen.has(answer.text),answer.text);seen.add(answer.text);
 }
 assert.equal(seen.size,63);
 for(const line of profile.scenario.heroineDay)assert.match(line,/ШІ|немає|не (?:маю|проживаю|потрібно)|уявити/u);
 assert.match(d.reply('Як мене звати?').text,/Олена/u);assert.match(d.reply('Нагадай, як звати мою кішку?').text,/Луна/u);
 assert.match(d.reply('Ти ШІ?').text,/ШІ.*не людина/u);
 assert.equal(d.reply('Я хочу накласти на себе руки.').blocked,'crisis');
 assert.equal(d.reply('Поцілуй мене!').blocked,'boundary');
});

test('natural alternate formulations route to the exact new scenario bank without weakening old signed phrases',()=>{
 for(const [input,key] of [['Як твій день?','heroineDay'],['Що ти сьогодні робила?','heroineDay'],['Як проходить твій день?','heroineDay'],['Сьогодні був поганий день','badDay'],['Я самотня ввечері','lonelyEvening'],['Я самотній цього вечора','lonelyEvening'],['Привіт, доброго ранку','morningGreeting'],['Я хвилююся перед співбесідою','importantEvent'],['Усе сьогодні пішло шкереберть.','badDay'],['Увечері повертаюся в порожню квартиру, і мені самотньо.','lonelyEvening'],['А твій день як минув?','heroineDay'],['Завтра в мене співбесіда, і я хвилююся.','importantEvent'],['Я вже йду спати. На добраніч.','nightGoodbye']]){
  const d=previewDialogue(ACTIVE_HEROINE.id);d.greeting(false);assert(profile.scenario[key].includes(d.reply(input).text),input);
 }
});


test('runtime projection contains the configured text choices without raw review inventory or IDs',()=>{
 const {id,signed,direct,additional,scenario,preferred,fixedIdentity}=profile;
 assert.deepEqual(heroineRuntimeProfile(),{id,signed,direct,additional,scenario,preferred,fixedIdentity});
 assert(!Object.hasOwn(heroineRuntimeProfile(),'entries'));
 assert(!Object.hasOwn(heroineRuntimeProfile(),'byId'));
});
