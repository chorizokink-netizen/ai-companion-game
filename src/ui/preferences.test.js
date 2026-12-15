import test from 'node:test';
import assert from 'node:assert/strict';
import {preferences,uiLanguage} from './preferences.js';
import {translate} from './copy.js';

test('device languages are used in preference order unless manually overridden',()=>{
  assert.equal(uiLanguage('auto',['fr-FR','pl-PL','en-GB']),'pl');
  assert.equal(uiLanguage('en',['uk-UA']),'en');
  assert.equal(uiLanguage('auto',['xx']),'uk');
});
test('settings always normalise to supported values',()=>{
  assert.deepEqual(preferences({language:'no',fontSize:'bad',contrast:'true',region:'bad'}),{language:'auto',fontSize:'standard',contrast:false,region:'auto'});
  assert.equal(preferences({region:'other'}).region,'other');
});
test('translated strings interpolate user text without translating it',()=>{
  assert.equal(translate('pl','{name} вдома',{name:'Міра'}),'Міра w domu');
  assert.equal(translate('en','Крок {current} з {total}',{current:2,total:3}),'Step 2 of 3');
});
