import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tryCallModel} from './startup-model.js';

test('failed warm attempt gets one retry, never a third',async()=>{
 let count=0;
 const fail=async()=>{++count;throw Error('offline')};
 assert.equal(await tryCallModel(fail,async()=>{++count;return 7}),7);
 assert.equal(count,2);count=0;
 await assert.rejects(tryCallModel(fail,fail),/offline/);
 assert.equal(count,2);
});
