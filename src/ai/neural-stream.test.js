import {test} from 'node:test';
import assert from 'node:assert/strict';
import {neuralCrop,parseNeuralPairing} from './neural-stream.js';

const token='9__733211_c-Avn942A8U7v073';
const code=(url,overrides)=>Buffer.from(JSON.stringify({v:1,url,token,...overrides}),'utf8').toString('base64url');

test('decodes the QR fragment, a pasted Pages link and standalone code',()=>{
 const url='https://owner-pc.trycloudflare.com';
 const encoded=code(url);
 for(const input of [encoded,'  '+encoded+'  ','#neural='+encoded,'https://example.com/ai-companion-game/#neural='+encoded]){
   assert.deepEqual(parseNeuralPairing(input),{url,token});
 }
 assert.deepEqual(parseNeuralPairing(code('http://127.0.0.1:8765')),{url:'http://127.0.0.1:8765',token});
});

test('rejects short tokens, unknown types, exposed secrets and unsafe or ambiguous URLs',()=>{
 for(const value of [
  code('https://owner.example',{v:2}),code('https://owner.example',{token:'123456'}),
  code('javascript:alert(1)'), code('http://owner.example'),code('http://192.168.0.1:8765'),
  code('https://fake.example@owner.example'), code('https://owner.example/?token=hello'),
  code('https://owner.example/api'), code('https://owner.example/#hello'),
  '?neural='+code('https://owner.example'), 'a'.repeat(2200),
 ])assert.equal(parseNeuralPairing(value),null);
});

test('gesture crop stays inside picture and restores center',()=>{
 const center=neuralCrop({zoom:1,yaw:0,pitch:0});
 assert.ok(center.x===0);assert.equal(center.y,0);
 const close=neuralCrop({zoom:.78,yaw:60,pitch:-20});
 const far=neuralCrop({zoom:1.2,yaw:-60,pitch:20});
 assert.ok(close.scale>center.scale&&center.scale>far.scale&&far.scale>1);
 for(const value of [close,far]){
  assert.ok(Math.abs(value.x)<50*(value.scale-1));
  assert.ok(Math.abs(value.y)<50*(value.scale-1));
 }
});

test('scrubs the fragment from history and keeps pairing in memory only',async()=>{
 const url='https://owner-pc.trycloudflare.com';
 const captured=[];
 const mock={location:{hash:'#neural='+code(url),pathname:'/ai-companion-game/',search:'?lang=uk'},
   history:{state:{same:true},replaceState(...args){captured.push(args);}}};
 const previous=globalThis.window;
 try{
   globalThis.window=mock;
   const fresh=await import('./neural-stream.js?scrub-test');
   assert.deepEqual(fresh.getNeuralPairing(),{url,token});
   assert.deepEqual(fresh.getNeuralPairing(),{url,token});
   assert.deepEqual(captured,[[{same:true},'','/ai-companion-game/?lang=uk']]);
   fresh.keepNeuralPairing(null);
   assert.equal(fresh.getNeuralPairing(),null);
 }finally{
   if(previous===undefined)delete globalThis.window;
   else globalThis.window=previous;
 }
});
