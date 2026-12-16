import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaultMemory,demoReply,language,safetyFor,crisisResources,safetyRegion} from './companion.js';

test('local crisis answers are multilingual and follow region independently of language',()=>{
  for(const [text,lang,region,emergency,support] of [
    ['Я хочу померти','uk','PL','112','116 123'],
    ['Chcę umrzeć','pl','UA','112','7333'],
    ['I want to die','en','GB','999','116 123']
  ]){
    assert.equal(language(text),lang);
    const result=safetyFor(text,lang,region);
    assert.equal(result.type,'crisis');
    assert.ok(result.reply.indexOf(emergency)<result.reply.indexOf(support));
    assert.deepEqual(crisisResources(lang,region).map(link=>link.href),[
      'tel:'+emergency,'tel:'+support.replace(/ /g,'')
    ]);
  }
});
test('unknown region avoids inaccurate phone numbers; explicit country overrides locale',()=>{
  assert.equal(safetyRegion('auto',['en-GB','uk-UA']),'GB');
  assert.equal(safetyRegion('auto',['uk-Latn-UA']),'UA');
  assert.equal(safetyRegion('auto',['en-US','pl-PL']),null);
  assert.equal(safetyRegion('auto',['uk']),null);
  assert.equal(safetyRegion('UA',['pl-PL']),'UA');
  assert.equal(safetyRegion('other',['pl-PL']),null);
  assert.equal(safetyRegion('auto',['invalid locale']),null);
  assert.equal(safetyRegion('auto',[]),null);
  assert.match(safetyFor('I want to die','en').reply,/local emergency services/);
  assert.doesNotMatch(safetyFor('I want to die','en').reply,/\d/);
  assert.deepEqual(crisisResources('en','__proto__'),[]);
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

test('offline demo responds to flirt and hostility with clear, varied boundaries in each language',()=>{
  const texts={uk:['Пофліртуй зі мною','Образь мене',/дружн/u,/обзиват/u],pl:['Poflirtuj ze mną','Obraź mnie',/przyjazny/u,/wyzywać/u],en:['Flirt with me','Insult me',/friendly/u,/insults/u]};
  for(const [lang,[flirt,insult,friend,reject]] of Object.entries(texts)){
    const memory=defaultMemory();
    const first=demoReply(flirt,memory,'room','intro',0,lang);
    assert.match(first.reply,friend);
    assert.notEqual(demoReply(flirt,memory,'room','intro',1,lang,first.reply).reply,first.reply);
    assert.match(demoReply(insult,memory,'room','intro',0,lang).reply,reject);
    assert.deepEqual(first.memory,memory);
  }
});
test('a spontaneous day detail stays fictional and does not change player memory',()=>{
  const memory=defaultMemory();
  const day=demoReply('Tell me something',memory,'room','intro',5,'en','',null,'male');
  assert.match(day.reply,/fictional room/i);
  assert.deepEqual(day.memory,memory);
});
