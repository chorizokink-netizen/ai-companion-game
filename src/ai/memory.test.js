import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultMemory,updateMemory,updateProfile,memoryRows,normalizeMemory,forgetLocal} from './memory.js';
import {demoReply} from './companion.js';

test('local current profile replaces fields, preserves interests and recalls the new name after reload',()=>{
  let m=defaultMemory();
  for(const text of ['Мене звати Марко. Мені 31 рік. Я живу в Києві. Мій день народження 12 травня. Я працюю дизайнером.','Я люблю джаз.',
     'Запам’ятай, що мене звати Олена. Мені 32 роки. Я живу у Львові. Мій день народження 25 червня. Я працюю редакторкою.']){
    m=updateMemory(m,text);
  }
  m=normalizeMemory(JSON.parse(JSON.stringify(m)));
  assert.deepEqual(m,{name:'Олена',profile:{age:'32',city:'Львові',birthday:'25 червня',occupation:'редакторкою'},facts:['джаз'],pending:['name','age','city','birthday','occupation']});
  assert.match(demoReply('Як мене звати?',m,'tea','engaged',0,'uk').reply,/Олена/);
  assert.doesNotMatch(JSON.stringify(memoryRows(m,[])),/Марко|Києві/);
});

test('server and local copies of a profile field produce one row, and deleting it clears the local copy',()=>{
  const legacy=normalizeMemory({name:'Марко',facts:['мене звати Марко','джаз']});
  const m=updateProfile(legacy,'Мене звати Олена.');
  const rows=memoryRows(m,[{id:7,kind:'name',text:'Олена'}]);
  assert.deepEqual(rows.map(f=>f.text),['Ім’я: Олена','джаз']);
  assert.deepEqual(memoryRows(forgetLocal(m,'name'),[]).map(f=>f.text),['джаз']);
});

test('an offline correction wins over an older server copy until the slot is updated on the server',()=>{
  let m=updateProfile(defaultMemory(),'Мене звати Марко.');
  m=updateMemory(m,'Мене звати Олена.');
  assert.deepEqual(memoryRows(m,[{id:7,kind:'name',text:'Марко'}]).map(f=>f.text),['Ім’я: Олена']);
  assert.deepEqual(m.pending,['name']);
  m=updateProfile(m,'Мене звати Олена.');
  assert.equal(m.pending,undefined);
});
