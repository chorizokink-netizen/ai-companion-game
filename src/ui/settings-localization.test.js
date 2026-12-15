import {test} from 'node:test';
import assert from 'node:assert/strict';
import {activities} from '../content.js';
import {localizedActivities} from './activity-copy.js';
import {settingsCopy} from './settings-copy.js';
import {memoryRows} from '../ai/memory.js';

test('each activity has complete text for Ukrainian, Polish and English with stable identifiers',()=>{
  for(const lang of ['uk','pl','en']) {
    const localized=localizedActivities(lang);
    assert.deepEqual(localized.map(({id,n})=>[id,n]),activities.map(({id,n})=>[id,n]));
    for(const [index,item] of localized.entries()) {
      for(const field of ['title','sub','cta','say','desc','answer']) {
        assert.ok(item[field]);
        if(lang!=='uk')assert.notEqual(item[field],activities[index][field]);
      }
    }
  }
  assert.equal(localizedActivities('constructor'),activities);
});

test('memory rows translate only generated labels, not personal fact values',()=>{
  const memory={name:'Олена',facts:['Малюю щосуботи'],profile:{city:'Львів'}};
  const remote=[{id:4,kind:'occupation',text:'лікарка'}];
  assert.deepEqual(memoryRows(memory,remote,key=>settingsCopy.en[key]??key).map(x=>x.text),
    ['Occupation: лікарка','Name: Олена','City: Львів','Малюю щосуботи']);
  assert.deepEqual(memoryRows(memory,remote,key=>settingsCopy.pl[key]??key).map(x=>x.text),
    ['Zawód: лікарка','Imię: Олена','Miasto: Львів','Малюю щосуботи']);
  assert.deepEqual(Object.keys(settingsCopy.en),Object.keys(settingsCopy.pl));
});
