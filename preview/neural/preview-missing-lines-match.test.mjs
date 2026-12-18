import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {selectPreviewDialogueClip} from './preview-missing-lines-match.mjs';
const m=JSON.parse(readFileSync(new URL('../../assets-src/neural-video/neural-packs/v2/mira-1/manifest.json',import.meta.url),'utf8'));
test('normalizes punctuation and stresses without dropping a question',()=>{
  const result=selectPreviewDialogueClip(m,'  Приві́т !!');
  assert.equal(result.kind,'exact');
  assert.equal(result.clip.id,'hello');
  assert.equal(selectPreviewDialogueClip(m,'Привіт?'),null);
});
test('uses whole equivalent phrases while preserving their question/statement mode',()=>{
  for(const [text,id] of [['Як почуваєшся сьогодні?','how-are-you'],['Поговорімо стільки, скільки тобі зараз хочеться.','together'],['Доброї ночі.','good-night'],['Привіт! Як тобі сьогодні?','how-are-you']]){
    const result=selectPreviewDialogueClip(m,text);
    assert.equal(result.kind,'equivalent');
    assert.equal(result.exact,false);
    assert.equal(result.clip.id,id);
  }
  assert.equal(selectPreviewDialogueClip(m,'Як ти сьогодні.'),null);
});
test('does not drop separate thoughts, negation, or a remembered name',()=>{
  for(const text of ['Привіт, Олено! Як тобі сьогодні?','Привіт! Чи пам’ятаєш моє ім’я?','Ні, мені не шкода.','Мені шкода, що так сталося. Можеш розповісти?','Рада, що ти на зв’язку. Як ти сьогодні?','Мою кішку звати Луна.'])assert.equal(selectPreviewDialogueClip(m,text),null,text);
  const bad={phrases:[{id:'how-are-you',text:'Як температура?'}]};
  assert.equal(selectPreviewDialogueClip(bad,'Як почуваєшся сьогодні?'),null);
});
