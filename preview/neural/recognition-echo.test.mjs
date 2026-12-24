import test from 'node:test';
import assert from 'node:assert/strict';
import {isRecentPreviewEcho,PREVIEW_ECHO_GRACE_MS} from './recognition.js';

test('delayed exact echo remains blocked immediately after the normal quiet guard',()=>{
  assert.equal(isRecentPreviewEcho('Привіт!','привіт.',350,600),true);
  assert.equal(isRecentPreviewEcho('Як справи?','Привіт!',350,600),false);
});
test('the same words from a person are accepted after the finite echo grace',()=>{
  assert.equal(isRecentPreviewEcho('Привіт!','Привіт!',350,350+PREVIEW_ECHO_GRACE_MS-1),true);
  assert.equal(isRecentPreviewEcho('Привіт!','Привіт!',350,350+PREVIEW_ECHO_GRACE_MS),false);
  assert.equal(isRecentPreviewEcho('Привіт!','Привіт!',350,15_000),false);
  assert.equal(isRecentPreviewEcho('Привіт!','Привіт!',undefined,400),false);
});
