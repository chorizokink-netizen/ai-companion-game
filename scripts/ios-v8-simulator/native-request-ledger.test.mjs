import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {nativeRequestLedger} from './native-request-ledger.mjs';
test('aborted two-byte range before response registration cannot leak active path',()=>{
 const rows=[],ledger=nativeRequestLedger(x=>rows.push(x)),res=new EventEmitter();
 res.destroyed=true;
 assert.equal(ledger.begin('listen.mp4','bytes=0-1',{},res),false);
 assert.equal(rows.at(-1).event,'abandoned');assert.equal(rows.at(-1).activePaths,0);
 const next=new EventEmitter();ledger.begin('smile.mp4','bytes=0-1',{},next);
 assert.equal(rows.at(-1).activePaths,1);next.emit('finish');next.emit('close');
 assert.equal(rows.at(-1).activePaths,0);assert.equal(rows.filter(x=>x.event==='close').length,1);
});
test('real simultaneous different paths are measured and each completion balances once',()=>{
 const rows=[],ledger=nativeRequestLedger(x=>rows.push(x)),a=new EventEmitter(),b=new EventEmitter();
 ledger.begin('listen.mp4','bytes=0-1',{},a);ledger.begin('smile.mp4','bytes=0-1',{},b);
 assert.equal(rows.at(-1).activePaths,2);
 a.emit('close');a.emit('finish');b.emit('finish');b.emit('close');
 assert.equal(rows.at(-1).activePaths,0);assert.equal(rows.filter(x=>x.event==='close').length,2);
});
