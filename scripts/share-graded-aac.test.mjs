import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {shareGradedAAC} from './share-graded-aac.mjs';

test('reuse only the exact existing AAC bytes, without changing pack or digest',async()=>{
  const root=await mkdtemp(join(tmpdir(),'aac-proof-'));
  const v3={path:'media-r6-v3-1122334455667788/'}, graded={path:'media-mobile-540-1122334455667788/',portraits:{'mira-1':{}},graded:true};
  const source=join(root,v3.path,'mira-1'), local=join(root,graded.path,'neural-packs','v4','mira-1');
  const bytes=Buffer.alloc(1536,5), sha256=createHash('sha256').update(bytes).digest('hex');
  try{
    await mkdir(source,{recursive:true});await mkdir(local,{recursive:true});
    const manifest=JSON.stringify({phrases:[{id:'one',file:'one.mp4',audio:{bytes:bytes.length,sha256}}]});
    await writeFile(join(local,'manifest.json'),manifest);
    await writeFile(join(source,'one.m4a'),bytes);
    await writeFile(join(local,'one.m4a'),Buffer.alloc(1536,6));
    await assert.rejects(shareGradedAAC(root,v3,graded),/nonidentical AAC/);
    await writeFile(join(local,'one.m4a'),bytes);
    assert.equal(await shareGradedAAC(root,v3,graded),bytes.length);
    assert.equal(graded.sharedAudioPath,v3.path);
    await assert.rejects(readFile(join(local,'one.m4a')),{code:'ENOENT'});
    assert.deepEqual(await readFile(join(source,'one.m4a')),bytes);
    assert.equal(await readFile(join(local,'manifest.json'),'utf8'),manifest);
  }finally{await rm(root,{recursive:true,force:true});}
});
