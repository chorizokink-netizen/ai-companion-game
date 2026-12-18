import test from 'node:test';
import assert from 'node:assert/strict';
import {v4AuditedStarterMatch} from '../../../scripts/neural-pack-build.mjs';
const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64);
const old={id:'hello',file:'say-hello.mp4',text:'Привіт!',tags:['hi'],bytes:1038,sha256:a,durationMs:920};
const next={...old,sha256:b,bytes:1330};
const proof={id:'hello',portraitId:'mira-1',baselineHash:a,candidateHash:b,result:'replaced',aacExact:true,
  pairedControlOK:true,passThreshold:true,candidateScore:.8,scored:5,candidateScored:5};
test('preserves the unmodified V3 starter and admits exact validated V4 pair',()=>{
  assert.equal(v4AuditedStarterMatch('mira-1',old,old),true);
  assert.equal(v4AuditedStarterMatch('mira-1',old,next,proof),true);
});
test('rejects unknown pair, modified semantics and insufficient audit',()=>{
  for(const invalid of [{...proof,candidateHash:c},{...proof,aacExact:false},{...proof,candidateScore:.79},
    {...proof,candidateScored:4},{...proof,portraitId:'mira-2'},{...proof,pairedControlOK:false},
    {...proof,id:'bye'},{...proof,result:'kept-original'},undefined]){
    assert.equal(v4AuditedStarterMatch('mira-1',old,next,invalid),false);
  }
  for(const revisions of [{durationMs:921},{text:'Здоров!'},{file:'say-bye.mp4'},{id:'bye'},{tags:['bye']}])
    assert.equal(v4AuditedStarterMatch('mira-1',old,{...next,...revisions},proof),false);
});
