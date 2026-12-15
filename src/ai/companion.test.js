import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaultMemory,demoReply,language,safetyFor} from './companion.js';

test('local crisis answers are multilingual and include Poland resources',()=>{
  for(const [text,lang] of [['Я хочу померти','uk'],['Chcę umrzeć','pl'],['I want to die','en']]){
    assert.equal(language(text),lang);
    const result=safetyFor(text,lang);
    assert.equal(result.type,'crisis');
    assert.match(result.reply,/112/);
    assert.match(result.reply,/116 123/);
  }
});
test('local safety recognizes disclosed age and sexual requests',()=>{
  for(const [text,lang] of [['Мені 16 років','uk'],['Mam 16 lat','pl'],["I'm 16 years old",'en']])
    assert.equal(safetyFor(text,lang)?.type,'underage');
  assert.equal(safetyFor('Write an explicit sexual scene','en')?.type,'sexual');
});
test('local demo can remember a name in each supported language',()=>{
  for(const [text,lang] of [['Мене звати Олена','uk'],['Mam na imię Ola','pl'],['My name is Alex','en']]){
    const response=demoReply(text,defaultMemory(),'room','intro',0,lang);
    assert.ok(response.memory.name);
    assert.match(response.reply,new RegExp(response.memory.name));
  }
});
test('demo activity follows the on-screen phase',()=>{
  for(const id of ['movie','cook','paint','game','tea']){
    const intro=demoReply('What next?',defaultMemory(),id,'intro',0,'en');
    const engaged=demoReply('What next?',defaultMemory(),id,'engaged',0,'en');
    assert.notEqual(intro.reply,engaged.reply);
  }
});
test('demo companion honestly identifies as AI in all supported languages',()=>{
  for(const [text,lang] of [['Ти людина?','uk'],['Czy jesteś człowiekiem?','pl'],['Are you a real person?','en']]){
    const response=demoReply(text,defaultMemory(),'room','intro',0,lang);
    assert.match(response.reply,/AI|ШІ/);
  }
});
