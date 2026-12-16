import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JOURNAL_LIMIT,journalDate,journalEntries,recordActivity} from './journal.js';

test('normalizes persistent activity entries without retaining any personal or chat fields',()=>{
  const storage=JSON.stringify([{activity:'movie',at:10,chat:'private'},null,{activity:'room',at:11},{activity:'tea',at:'12'},{activity:'cook',at:15}]);
  assert.deepEqual(journalEntries(JSON.parse(storage)),[{activity:'cook',at:15},{activity:'movie',at:10}]);
  assert.deepEqual(journalEntries({}),[]);
});
test('records only valid completed activities, latest first, with a bound',()=>{
  let entries=[];
  for(let i=0;i<JOURNAL_LIMIT+2;i++)entries=recordActivity(entries,'paint',i);
  assert.equal(entries.length,JOURNAL_LIMIT);
  assert.equal(entries[0].at,JOURNAL_LIMIT+1);
  assert.equal(entries.at(-1).at,2);
  assert.deepEqual(recordActivity(entries,'room',500),entries);
  assert.deepEqual(recordActivity(entries,'paint',JOURNAL_LIMIT+1),entries);
});
test('displays the local date of the stored timestamp in the chosen language',()=>{
  const at=Date.parse('2026-12-15T23:30:00Z');
  assert.match(journalDate(at,'en','Europe/Warsaw'),/December 16, 2026/);
  assert.match(journalDate(at,'pl','Europe/Warsaw'),/16 grudnia 2026/);
  assert.match(journalDate(at,'uk','Europe/Kyiv'),/16 грудня 2026/);
});
