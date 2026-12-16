import assert from 'node:assert/strict';
import test from 'node:test';
import {checkCallServer,normaliseCallUrl} from './call-settings.js';

test('call server URL requires HTTPS and strips only trailing slash',()=>{
 assert.equal(normaliseCallUrl(' https://example.test/companion/// '),'https://example.test/companion');
 assert.equal(normaliseCallUrl(''),'');
 for(const url of ['http://localhost:9000','javascript:alert(1)','https://name:secret@example.test','https://example.test?q=1','https://example.test/#bad'])
   assert.throws(()=>normaliseCallUrl(url));
});

test('call health is tested without ambient credentials, memory keys or redirects',async()=>{
 const fetchImpl=async(url,request)=>{
   assert.equal(url,'https://example.test/api/health');
   assert.equal(request.credentials,'omit');
   assert.equal(request.redirect,'error');
   assert.deepEqual(request.headers,{Authorization:'Bearer one-session'});
   return Response.json({ok:true,mode:'live'});
 };
 assert.equal((await checkCallServer({url:'https://example.test',token:'one-session'},{fetchImpl})).mode,'live');
 await assert.rejects(checkCallServer({url:'https://example.test'},{fetchImpl:()=>new Response('maintenance',{status:503})}));
 await assert.rejects(checkCallServer({url:'https://example.test'},{fetchImpl:()=>Response.json({ok:true})}));
});
