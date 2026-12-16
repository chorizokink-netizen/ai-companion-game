import assert from 'node:assert/strict';
import test from 'node:test';
import {callPairing,readCallPairing,forgetCallPairing,checkCallHealth,watchCallHealth,socketCallFetch} from './live-call.js';
import {runCallTurn} from './call-brain.js';

const token='A'.repeat(43), url='https://quiet-paired.trycloudflare.com';
const config=callPairing(url,token);
const start={type:'start',version:1,language:'uk',crisis:false};
const turn={message:'Чи можна щось почитати?',adultConfirmed:true};

test('pairing is restricted to the Quick Tunnel origin and a private, non-URL bearer',()=>{
  assert.equal(config.url,url);
  for(const address of [
    'http://quiet-paired.trycloudflare.com','https://quiet-paired.trycloudflare.com.evil.example',
    'https://quiet-paired.trycloudflare.com@evil.example','https://foo.bar.trycloudflare.com',
    'https://quiet-paired.trycloudflare.com/x','https://quiet-paired.trycloudflare.com:4000',
    'https://quiet-paired.trycloudflare.com/?q=test','https://quiet-paired.trycloudflare.com/#fragment'
  ])assert.equal(callPairing(address,token),null);
  assert.equal(callPairing(url,'short'),null);
});
test('a fragment is consumed and only retained in the tab; a bad link cannot leave a previous token active',()=>{
  class Session extends Map{getItem(k){return this.get(k)}setItem(k,v){this.set(k,v)}removeItem(k){this.delete(k)}}
  const storage=new Session(), calls=[];
  const base={pathname:'/ai-companion-game/',search:'?incoming-call=1'};
  const hist={state:'state',replaceState:(state,title,target)=>calls.push([state,title,target])};
  const link={...base,hash:'#'+new URLSearchParams({callServer:url,callToken:token})};
  assert.deepEqual(readCallPairing({loc:link,hist,storage}),{config,invalid:false});
  assert.deepEqual(calls,[['state','','/ai-companion-game/?incoming-call=1']]);
  assert.deepEqual(readCallPairing({loc:base,hist,storage}),{config,invalid:false});
  assert.deepEqual(readCallPairing({loc:{...link,hash:link.hash+'&callToken='+token},hist,storage}),{config:null,invalid:true});
  assert.deepEqual(readCallPairing({loc:base,hist,storage}),{config:null,invalid:false});
  readCallPairing({loc:link,hist,storage});forgetCallPairing(storage);
  assert.equal(storage.size,0);
});
test('health reconnect only retries authenticated GET, validates JSON, and stops on denial',async()=>{
  const results=[new Response('tunnel offline',{status:502}),new Response('<html>Challenge</html>'),Response.json({ok:true})];
  const states=[],pauses=[];
  const health=watchCallHealth(config,{
    onState:s=>states.push(s),pause:async(ms)=>pauses.push(ms),
    fetchImpl:async (target,options)=>{
      assert.equal(target,url+'/api/call/health');
      assert.equal(options.headers.Authorization,'Bearer '+token);
      assert.equal(options.credentials,'omit');
      assert.equal(options.redirect,'error');
      assert.equal(options.body,undefined);
      return results.shift();
    },
  });
  await health.done;
  assert.deepEqual(states,['offline','offline','online']);
  assert.deepEqual(pauses,[1000,2000]);
  assert.equal(await checkCallHealth(config,{fetchImpl:async()=>new Response(null,{status:401})}),'invalid');
});

test('WebSocket streams ordered audio before completion, without URL credentials or chat-history persistence',async()=>{
  const sent=[],sounded=[];
  const first=Promise.withResolvers(),allowDone=Promise.withResolvers();
  let closed=0;
  class Socket {
    constructor(url,...params){
      assert.equal(url,'wss://quiet-paired.trycloudflare.com/api/call/socket');
      assert.deepEqual(params,[]);
      this.readyState=0;
      queueMicrotask(()=>{this.readyState=1;this.onopen()});
    }
    emit(item){this.onmessage({data:JSON.stringify(item)})}
    send(body){
      sent.push(JSON.parse(body));
      this.emit(start);this.emit({type:'sentence',seq:0,text:'Почитай щось легке.'});
      this.emit({type:'audio',seq:0,engine:'browser',audio:null,visemes:[]});
      allowDone.promise.then(()=>this.emit({type:'done',mode:'live',sentences:1}));
    }
    close(){this.readyState=3;closed++;this.onclose?.()}
  }
  const done=runCallTurn(config,turn,{fetchImpl:socketCallFetch(config,{Socket}),speak:(line,locale,hooks)=>{
    sounded.push(line);hooks.onStart();first.resolve();hooks.onEnd();return true;
  }});
  await first.promise;
  assert.deepEqual(sounded,['Почитай щось легке.']);
  assert.deepEqual(sent,[{token,turn}]);
  allowDone.resolve();
  assert.equal((await done).mode,'live');
  assert.equal(closed,1);
});
test('close or hang-up interrupts a turn and never reconnects with the transcript',async()=>{
  const open=Promise.withResolvers(),abort=new AbortController();
  let opens=0,sends=0,closes=0;
  class Socket {
    constructor(){opens++;this.readyState=0;queueMicrotask(()=>{this.readyState=1;this.onopen()})}
    send(){sends++;open.resolve(this)}
    close(){this.readyState=3;closes++;this.onclose()}
  }
  const result=runCallTurn(config,turn,{signal:abort.signal,fetchImpl:socketCallFetch(config,{Socket})});
  const failed=assert.rejects(result,/abort|interrupt/i);
  await open.promise;
  abort.abort();
  await failed;
  assert.deepEqual({opens,sends,closes},{opens:1,sends:1,closes:1});
});
