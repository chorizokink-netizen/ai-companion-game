import test from 'node:test';
import assert from 'node:assert/strict';
import {timeFromMinute,minuteFromTime} from './reminder.js';

test('daily reminder preserves local clock input and rejects invalid settings',()=>{
  for(const time of ['00:00','08:07','20:00','23:59'])assert.equal(timeFromMinute(minuteFromTime(time)),time);
  for(const invalid of ['',null,'8:30','24:00','20:60','20:00:00','19:3'])assert.equal(minuteFromTime(invalid),null);
  assert.equal(timeFromMinute(-1),'20:00');
});
