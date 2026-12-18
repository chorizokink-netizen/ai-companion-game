import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';

const base=new URL(process.argv[2]??'https://chorizokink-netizen.github.io/ai-companion-game/');
const proof=JSON.parse(await readFile(new URL('../../../assets-src/neural-video/selfies-v3/checks.json',import.meta.url)));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
for(const [file,expected] of Object.entries(proof.files)){
  const response=await fetch(new URL('video-mode/'+file,base));
  assert.equal(response.status,200,file);
  assert.match(response.headers.get('content-type')??'',/^image\/jpeg/i);
  const bytes=Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.length,expected.bytes,file);
  assert.equal(digest(bytes),expected.sha256,file);
  console.log(file,bytes.length,expected.cosine);
}
