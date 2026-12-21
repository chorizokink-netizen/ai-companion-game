import test from 'node:test';
import assert from 'node:assert/strict';
import {quietClipCache} from './quiet-clip-cache.mjs';

test('quiet clip cache uses stable byte identities, least recent eviction and a hard byte limit',()=>{
  const cache=quietClipCache(9,3),listen=new ArrayBuffer(4),nod=new ArrayBuffer(4);
  cache.put('listen',listen);cache.put('nod',nod);
  assert.equal(cache.get('listen'),listen);
  cache.put('glance',new ArrayBuffer(3));
  assert.equal(cache.get('nod'),undefined);
  assert.equal(cache.get('listen'),listen);
  cache.put('large',new ArrayBuffer(10));
  assert.equal(cache.get('large'),undefined);
  cache.put('listen',new ArrayBuffer(2));
  cache.put('shake',new ArrayBuffer(3));
  assert.equal(cache.get('glance').byteLength,3);
  assert.equal(cache.get('listen').byteLength,2);
  assert.equal(cache.get('shake').byteLength,3);
  cache.put('smile',new ArrayBuffer(1));
  assert.equal(cache.get('glance'),undefined);
  cache.clear();
  assert.equal(cache.get('listen'),undefined);
});
