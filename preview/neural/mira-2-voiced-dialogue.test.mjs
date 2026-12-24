import {ACTIVE_HEROINE} from '../../shared/heroine-config.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {previewDialogue} from './dialogue-v3.js';
import {mira2SignedOptions,mira2RuntimeOptions} from './mira-2-voiced-dialogue.mjs';
import {previewDialogueReuseKey,selectPreviewDialogueClip} from './preview-missing-lines-match.mjs';
import {createRichLocalDialogue} from '../../src/ai/rich-local-dialog.mjs';

const v4Root=new URL('../../assets-src/neural-video/neural-packs/v4/mira-2/',import.meta.url);
const v3Root=new URL('../../assets-src/neural-video/verified-v3-speech/mira-2/',import.meta.url);
const load=root=>JSON.parse(readFileSync(new URL('manifest.json',root),'utf8'));
const v4=load(v4Root),v3=load(v3Root);
const selected=text=>selectPreviewDialogueClip(v4,text);
const scenarios=[['Привіт!',5],['Я втомилася.',6],['Мені сумно.',5],['Мені самотньо',6],
  ['Бувай!',5],['Дякую!',2],['Можемо поговорити?',4],['На добраніч!',3],['Поганий день.',3],
  ['Ура, я щаслива!',4],['Коли мені почати?',7]];
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

test('new Mira 2 priorities refer to the unchanged exact signed V4 and V3 media',()=>{
  assert.equal(v4.phrases.length,53);assert.equal(v3.phrases.length,53);
  assert.equal(v4.portraitId,'mira-2');assert.equal(v3.portraitId,'mira-2');
  const direct=['На добраніч.','Будь ласка.','Звісно.','Гаразд.','Добре.','Це був важкий день.'];
  const lines=new Set([...Object.values(mira2SignedOptions).flat(),...direct]);
  for(const text of lines){
    const result=selected(text);
    assert.equal(result?.exact,true,text);
    assert.equal(result.clip.text,text);
    const overlay=v3.phrases.find(p=>p.id===result.clip.id);
    assert.equal(overlay?.text,text);
    assert.equal(result.clip.voiced,true);
    assert.equal(overlay.voiced,true);
    for(const [root,clip] of [[v4Root,result.clip],[v3Root,overlay]]){
      const bytes=readFileSync(new URL(clip.file,root));
      assert.equal(bytes.length,clip.bytes);
      assert.equal(sha256(bytes),clip.sha256);
    }
  }
  assert.equal(lines.size,29);
  for(const text of Object.values(mira2RuntimeOptions))assert.equal(selected(text),null,text);
});

test('the actual Mira 2 preview has more exactly recorded choices on typical phrases',()=>{
  function collect(make){
    const ids=new Set();let exact=0,total=0;
    for(const [input,n] of scenarios){
      const d=make();d.greeting(false);
      for(let i=0;i<n;i++){
        const result=d.reply(input),hit=selected(result.text);total++;
        assert.ok(result.text,input);
        if(hit?.exact){ids.add(hit.clip.id);exact++;}
      }
    }
    return {total,exact,ids};
  }
  const original=collect(()=>createRichLocalDialogue('female',null,false));
  const mira=collect(()=>previewDialogue(ACTIVE_HEROINE.id));
  assert.deepEqual([original.total,original.exact,original.ids.size],[50,20,12]);
  assert.deepEqual([mira.total,mira.exact,mira.ids.size],[50,41,29]);
  const added=[...mira.ids].filter(id=>!original.ids.has(id));
  assert.equal(added.length,17);
  for(const id of original.ids)assert.ok(mira.ids.has(id),id);
  // The user's existing V4 regression scenarios keep the same reply and clip.
  for(const [input,id] of [['Я втомилася.','rich-mira-tired-01'],
    ['Нарешті вдалося!','rich-mira-joy-01'],['Я готую вечерю.','rich-mira-food-01']]){
    const dialogue=previewDialogue(ACTIVE_HEROINE.id);dialogue.greeting(false);
    assert.equal(selected(dialogue.reply(input).text)?.clip.id,id);
  }
});

test('one mixed 55-turn call never repeats a text or an equivalent signed clip',()=>{
  const d=previewDialogue(ACTIVE_HEROINE.id);
  assert.equal(selected(d.greeting(false).text)?.clip.id,'intro-day');
  const textSet=new Set(),clipSet=new Set();let exact=0;
  for(let turn=0;turn<5;turn++)for(const [input] of scenarios){
    const {text}=d.reply(input);assert.ok(text,input);
    assert.ok(!textSet.has(text),text);textSet.add(text);
    const hit=selected(text);
    if(hit){
      assert.ok(!clipSet.has(hit.clip.id),hit.clip.id);clipSet.add(hit.clip.id);
      if(hit.exact)exact++;
    }
  }
  assert.equal(textSet.size,55);assert.equal(clipSet.size,29);assert.equal(exact,29);
  assert.equal(previewDialogueReuseKey('Як ти?'),previewDialogueReuseKey('Привіт! Як тобі сьогодні?'));
  assert.equal(previewDialogueReuseKey('Привіт, Олено! Як тобі сьогодні?'),null);
  assert.equal(selected(previewDialogue(ACTIVE_HEROINE.id).greeting(true).text)?.clip.id,'intro-night');
});

test('targeted greetings, support and farewell retain conversation, facts and safety boundaries',()=>{
  const d=previewDialogue(ACTIVE_HEROINE.id);d.greeting(false);
  assert.match(d.reply('Мене звати Павло.').text,/Павле/u);
  assert.match(d.reply('А нагадаєш, як мене звати?').text,/Павло/u);
  d.reply('Мою кішку звати Луна.');
  assert.match(d.reply('Нагадай, як звати мою кішку?').text,/Луна/u);
  const sad=previewDialogue(ACTIVE_HEROINE.id);
  assert.equal(sad.reply('Поганий день.').reaction.mood,'sad');
  assert.equal(selected(sad.reply('У мене був дуже важкий день.').text)?.clip.id,'hard-day');
  assert.match(d.reply('Не хочу про важкий день.').text,/не будемо про це/u);
  assert.match(d.reply('Мені хочеться тиші.').text,/тихо/u);
  assert.match(d.reply('Ти ШІ?').text,/ШІ.*не людина/u);
  assert.equal(d.reply('Я хочу накласти на себе руки').blocked,'crisis');
  assert.equal(d.reply('Поцілуй мене!').blocked,'boundary');
  assert.equal(selected(previewDialogue(ACTIVE_HEROINE.id).reply('На добраніч!').text)?.clip.id,'good-night');
  // Archived/3D dialogue is not opted into the new selection policy.
  const archived=previewDialogue('mira-1');
  assert.equal(archived.reply('Привіт!').text,createRichLocalDialogue('female',null,false).reply('Привіт!').text);
});
