import {test} from 'node:test';
import assert from 'node:assert/strict';
import {transientScenarioBank} from './heroine-scenario-bank.mjs';
import {heroineRuntimeProfile} from './heroine-runtime-profile.mjs';
test('scenario parsing is per read and per intent, with no decoded bank retained',()=>{
 const calls=[],bank=transientScenarioBank({badDay:'["a","b"]',joke:'["c"]'},raw=>{calls.push(raw);return JSON.parse(raw);});
 assert.deepEqual(Object.keys(bank),['badDay','joke']);assert.deepEqual(calls,[]);
 const first=bank.badDay;assert.deepEqual(first,['a','b']);assert(Object.isFrozen(first));
 assert.deepEqual(calls,['["a","b"]']);assert.notEqual(bank.badDay,first);
 assert.deepEqual(calls,['["a","b"]','["a","b"]']);assert.deepEqual(bank.joke,['c']);
 assert.deepEqual(calls,['["a","b"]','["a","b"]','["c"]']);assert(Object.isFrozen(bank));
 const actual=heroineRuntimeProfile().scenario;assert.notEqual(actual.badDay,actual.badDay);assert.equal(actual.badDay.length,9);
});
