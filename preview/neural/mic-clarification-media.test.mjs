import test from 'node:test';
import assert from 'node:assert/strict';
import {selectPreviewDialogueClip} from './preview-missing-lines-match.mjs';
import {warmMicClarification} from '../../shared/call-mic-clarification.mjs';

test('gentle microphone retry cannot play a blunt recorded utterance',()=>{
 const original={id:'mic-retry',text:'Ти говориш чи ні?',voiced:true,file:'legacy-mic-retry.mp4'};
 const manifest={phrases:[original]};
 assert.equal(selectPreviewDialogueClip(manifest,warmMicClarification(original.text)),null);
 const warm={id:'mic-retry-warm',text:'Мені тебе не чути, можеш сказати ще раз?',voiced:true,file:'mic-retry-warm.mp4'};
 assert.equal(selectPreviewDialogueClip({phrases:[original,warm]},warm.text)?.clip,warm);
});
