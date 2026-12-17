import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createCallAcknowledgmentPicker,callAcknowledgments} from './call-acknowledgment.mjs';
import {CALL_TURN_PREVIEW_MS,createCallTurnQueue} from './call-turn-queue.js';

function fixture(){
  let now=0,id=0;
  const jobs=new Map(),previews=[],replies=[];
  const clock={now:()=>now,setTimeout(fn,ms){jobs.set(++id,{at:now+ms,fn});return id},clearTimeout(key){jobs.delete(key)}};
  const turn=createCallTurnQueue(clock,(...entry)=>replies.push([now,...entry]),(...entry)=>previews.push([now,...entry]));
  function tick(ms){
    const target=now+ms;
    while(jobs.size){
      const [key,job]=[...jobs].sort((a,b)=>a[1].at-b[1].at)[0];
      if(job.at>target)break;
      now=job.at;jobs.delete(key);job.fn();
    }
    now=target;
  }
  return {turn,tick,previews,replies};
}

test('backchannels occupy two of each five eligible turns and never repeat',()=>{
  const pick=createCallAcknowledgmentPicker(()=>0);
  const heard=[];
  const choices=Object.keys(callAcknowledgments);
  const played=Array.from({length:25},()=>pick(choices,id=>!!heard.push(id)));
  assert.equal(heard.length,10);
  assert.ok(played.every((started,i)=>!started||!played[i-1]));
  assert.ok(heard.every((id,i)=>id!==heard[i-1]));
  assert.equal(choices.length,8);
});

test('preview handles VAD and final independently; final reply still waits 650 ms',()=>{
  const {turn,tick,previews,replies}=fixture();
  turn.began();tick(300);turn.ended();tick(65);turn.finals('Сьогодні я втомився.');
  tick(CALL_TURN_PREVIEW_MS-65);
  assert.deepEqual(previews,[[300+CALL_TURN_PREVIEW_MS,'Сьогодні я втомився.',{speechEndedAt:300,recognizedAt:365,source:'web-speech'}]]);
  assert.deepEqual(replies,[]);
  tick(650-CALL_TURN_PREVIEW_MS);
  assert.equal(replies[0][0],950);
});
test('a fragment and a resumed VAD do not play an acknowledgment or commit an answer',()=>{
  const {turn,tick,previews,replies}=fixture();
  turn.began();tick(300);turn.ended();turn.finals('Я хотів сказати');
  tick(450);assert.deepEqual(previews,[]);assert.deepEqual(replies,[]);
  turn.began();tick(40);turn.ended();turn.finals('але нічого,');
  tick(450);assert.deepEqual(previews,[]);
  turn.began();tick(40);turn.ended();turn.finals('можемо поговорити завтра.');
  tick(400);turn.began();tick(650);
  assert.deepEqual(previews,[]);assert.deepEqual(replies,[]);
});

test('late final can still commit the reply but does not insert a late filler',()=>{
  const {turn,tick,previews,replies}=fixture();
  turn.began();tick(100);turn.ended();tick(500);turn.finals('Я готовий говорити.');
  tick(150);
  assert.deepEqual(previews,[]);
  assert.equal(replies.length,1);
});

test('both voice packs contain distinct short 22.05 kHz local PCM files',async()=>{
  const hashes=new Set();
  for(const cast of ['female','male'])for(const id of Object.keys(callAcknowledgments)){
    const bytes=await readFile(new URL('../../public/voice/ack-'+cast+'-'+id+'.wav',import.meta.url));
    assert.equal(bytes.toString('ascii',0,4),'RIFF');
    assert.equal(bytes.toString('ascii',8,12),'WAVE');
    assert.equal(bytes.readUInt16LE(20),1);
    assert.equal(bytes.readUInt16LE(22),1);
    assert.equal(bytes.readUInt32LE(24),22050);
    assert.equal(bytes.readUInt16LE(34),16);
    assert.equal(bytes.readUInt32LE(40),bytes.length-44);
    assert.ok(bytes.length>=4454&&bytes.length<=57374);
    hashes.add(createHash('sha256').update(bytes).digest('hex'));
  }
  assert.equal(hashes.size,16);
});
