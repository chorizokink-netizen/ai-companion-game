import {test} from 'node:test';
import assert from 'node:assert/strict';
import {serverRequest} from './server.js';

const config={url:'https://companion.example.test',token:'test-token'};

function native(request){
  globalThis.window={Capacitor:{isNativePlatform:()=>true,getPlatform:()=> 'android',Plugins:{CapacitorHttp:{request}}}};
}

test('Android HTTP bridge POST has finite native timeouts and never follows redirects',async()=>{
  let sent;
  native(async opts=>{sent=opts;return {status:200,data:{reply:'Привіт'}}});
  assert.deepEqual(await serverRequest(config,'/api/chat',{method:'POST',body:{message:'Привіт'},timeout:20000}),{reply:'Привіт'});
  assert.equal(sent.url,'https://companion.example.test/api/chat');
  assert.equal(sent.disableRedirects,true);
  assert.equal(sent.connectTimeout,8000);
  assert.equal(sent.readTimeout,20000);
  assert.equal(sent.headers.Authorization,'Bearer test-token');
  assert.match(sent.headers['X-Memory-Key'],/^[a-f0-9]{64}$/);
  assert.deepEqual(sent.data,{message:'Привіт'});
});

test('Android stops waiting for stalled or canceled native requests',async()=>{
  let starts=0;native(()=>{starts++;return new Promise(()=>{})});
  await assert.rejects(serverRequest(config,'/api/chat',{method:'POST',body:{message:'Hi'},timeout:30}),{name:'AbortError'});
  const controller=new AbortController();
  controller.abort();
  await assert.rejects(serverRequest(config,'/api/memory',{signal:controller.signal}),{name:'AbortError'});
  assert.equal(starts,1);
});

test('native redirects are rejected without parsing redirected data',async()=>{
  native(async()=>({status:302,data:'redirect'}));
  await assert.rejects(serverRequest(config,'/api/chat'),/Companion API unavailable/);
});

test('web continues to send via standard fetch without following redirects',async()=>{
  delete globalThis.window;
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async (url,options)=>{
      assert.equal(url,'https://companion.example.test/api/memory');
      assert.equal(options.redirect,'error');
      assert.equal(options.credentials,'omit');
      return {ok:true,status:200,json:async()=>({facts:[]})};
    };
    assert.deepEqual(await serverRequest(config,'/api/memory'),{facts:[]});
  }finally{globalThis.fetch=original}
});
